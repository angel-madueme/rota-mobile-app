/**
 * ROTA — Central API Client
 * Enforces API-CONTRACT.md protocols:
 * - Base URL from app/src/config/env.ts
 * - Envelope unwrapping: { data } and { error: { code, message } }
 * - HTTP status-based branching on INTERNAL errors (500 vs 503)
 * - Retry-After parsing on 429 RATE_LIMITED
 * - Request correlation via X-Request-Id reflection and propagation
 * - Single-flight refresh mutex on 401 UNAUTHENTICATED
 * - Graceful failure handling on offline/network errors without session loss
 */

import { getApiBaseUrl } from '../config/env';
import { secureStore } from './secureStore';
import { clearQueryClient } from './queryClient';
import { logger } from './logger';

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'TOKEN_REUSED'
  | 'EMAIL_NOT_VERIFIED'
  | 'TOKEN_USED'
  | 'RATE_LIMITED'
  | 'INTERNAL'
  | (string & {});

export interface ApiErrorOptions {
  code: ApiErrorCode;
  message: string;
  status: number;
  retryAfter?: number;
  requestId?: string;
  cause?: unknown;
}

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly retryAfter?: number;
  readonly requestId?: string;

  constructor({ code, message, status, retryAfter, requestId, cause }: ApiErrorOptions) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
    this.requestId = requestId;
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  params?: Record<string, string | number | boolean | undefined>;
  skipAuth?: boolean;
  requestId?: string;
  timeoutMs?: number;
  _retryCount?: number;
}

let activeRefreshPromise: Promise<string> | null = null;
let currentSessionEpoch = 0;

let externalAccessTokenGetter: (() => string | null) | null = null;
let externalAccessTokenSetter: ((token: string) => void) | null = null;
let externalSessionTerminator: (() => void | Promise<void>) | null = null;

export function setAccessTokenGetter(fn: () => string | null): void {
  externalAccessTokenGetter = fn;
}

export function setAccessTokenSetter(fn: (token: string) => void): void {
  externalAccessTokenSetter = fn;
}

export function setSessionTerminator(fn: () => void | Promise<void>): void {
  externalSessionTerminator = fn;
}

/**
 * Signals that the active session was deliberately logged out,
 * causing any in-flight refresh to discard its results.
 */
export function invalidateInFlightRefresh(): void {
  currentSessionEpoch++;
  activeRefreshPromise = null;
}

export function generateRequestId(): string {
  const rand = Math.random().toString(36).substring(2, 10);
  const time = Date.now().toString(36);
  return `req_${time}_${rand}`;
}

function isAuthEndpoint(endpoint: string): boolean {
  return (
    endpoint.includes('/auth/login') ||
    endpoint.includes('/auth/refresh') ||
    endpoint.includes('/auth/magic-link/verify') ||
    endpoint.includes('/auth/signup') ||
    endpoint.includes('/auth/magic-link') ||
    endpoint.includes('/auth/password-reset/request') ||
    endpoint.includes('/auth/password-reset/confirm')
  );
}

async function endSessionDueToAuthFailure(): Promise<void> {
  await secureStore.clear();
  clearQueryClient();
  if (externalSessionTerminator) {
    await externalSessionTerminator();
  }
}

/**
 * Performs an HTTP request with automatic envelope handling and refresh serialization.
 */
export async function apiRequest<T = unknown>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const baseUrl = getApiBaseUrl().replace(/\/+$/, '');
  const urlPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

  // Assemble query parameters if provided
  let fullUrl = `${baseUrl}${urlPath}`;
  if (options.params) {
    const searchParams = new URLSearchParams();
    for (const [key, value] of Object.entries(options.params)) {
      if (value !== undefined) {
        searchParams.append(key, String(value));
      }
    }
    const queryString = searchParams.toString();
    if (queryString) {
      fullUrl += `${fullUrl.includes('?') ? '&' : '?'}${queryString}`;
    }
  }

  const requestId = options.requestId || generateRequestId();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Request-Id': requestId,
    ...(options.headers as Record<string, string>),
  };

  // Attach Authorization header if access token exists and not skipped
  if (!options.skipAuth && !headers.Authorization) {
    const token = externalAccessTokenGetter?.();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let bodyPayload: BodyInit | undefined;
  if (options.body !== undefined) {
    if (typeof options.body === 'string') {
      bodyPayload = options.body;
      if (!headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
    } else {
      bodyPayload = JSON.stringify(options.body);
      headers['Content-Type'] = 'application/json';
    }
  }

  const timeoutMs = options.timeoutMs ?? 60000;
  const abortController = new AbortController();
  const timer = setTimeout(() => {
    abortController.abort(new Error('Request timed out'));
  }, timeoutMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  let response: Response;
  try {
    response = await fetch(fullUrl, {
      ...options,
      signal: options.signal || abortController.signal,
      headers,
      body: bodyPayload,
    });
  } catch (netError) {
    // Network errors must NOT terminate session (Rule: app must work offline)
    throw netError;
  } finally {
    clearTimeout(timer);
  }

  const responseRequestId = response.headers.get('X-Request-Id') || requestId;
  const status = response.status;

  // Handle 401 UNAUTHENTICATED on protected routes
  if (status === 401 && !options.skipAuth && (options._retryCount || 0) === 0 && !isAuthEndpoint(endpoint)) {
    try {
      const newAccessToken = await runSingleFlightRefresh();
      // Retry original request once with new token
      return await apiRequest<T>(endpoint, {
        ...options,
        _retryCount: (options._retryCount || 0) + 1,
        headers: {
          ...options.headers,
          Authorization: `Bearer ${newAccessToken}`,
        },
      });
    } catch (refreshErr) {
      // If refresh failed with 401 (UNAUTHENTICATED or TOKEN_REUSED), session was terminated inside runSingleFlightRefresh
      throw refreshErr;
    }
  }

  // Parse response body
  let responseJson: unknown = null;
  const contentType = response.headers.get('Content-Type') || '';
  if (contentType.includes('application/json')) {
    try {
      responseJson = await response.json();
    } catch {
      // Malformed JSON from server
    }
  }

  // Handle successful response envelope: { data }
  if (response.ok) {
    if (responseJson && typeof responseJson === 'object' && 'data' in responseJson) {
      return (responseJson as { data: T }).data;
    }
    return responseJson as T;
  }

  // Parse error envelope: { error: { code, message } }
  const rawError = (responseJson as { error?: { code?: string; message?: string } })?.error;

  // 1. Branch on HTTP status for 429 RATE_LIMITED
  if (status === 429) {
    const retryAfterHeader = response.headers.get('Retry-After');
    let retryAfter: number | undefined;
    if (retryAfterHeader) {
      const parsed = parseInt(retryAfterHeader, 10);
      if (!Number.isNaN(parsed)) {
        retryAfter = parsed;
      }
    }

    throw new ApiError({
      code: (rawError?.code as ApiErrorCode) || 'RATE_LIMITED',
      message: rawError?.message || 'Rate limit exceeded',
      status: 429,
      retryAfter,
      requestId: responseRequestId,
    });
  }

  // 2. Branch on HTTP status for INTERNAL (500 vs 503) per API-CONTRACT §4.1 Rule 2
  if (status === 503) {
    throw new ApiError({
      code: 'INTERNAL',
      message: rawError?.message || 'Service temporarily unavailable',
      status: 503,
      requestId: responseRequestId,
    });
  }

  if (status === 500) {
    throw new ApiError({
      code: 'INTERNAL',
      message: rawError?.message || 'Internal server error',
      status: 500,
      requestId: responseRequestId,
    });
  }

  // 3. Other API error codes (VALIDATION_ERROR, UNAUTHENTICATED, TOKEN_REUSED, etc.)
  throw new ApiError({
    code: (rawError?.code as ApiErrorCode) || 'INTERNAL',
    message: rawError?.message || `Request failed with status ${status}`,
    status,
    requestId: responseRequestId,
  });
}

/**
 * Runs a serialized refresh call. All concurrent requests wait on the same promise.
 */
export async function runSingleFlightRefresh(): Promise<string> {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  const startEpoch = currentSessionEpoch;

  activeRefreshPromise = (async () => {
    const storedRefreshToken = await secureStore.getRefreshToken();
    if (!storedRefreshToken) {
      const err = new ApiError({
        code: 'UNAUTHENTICATED',
        message: 'No refresh token available',
        status: 401,
      });
      await endSessionDueToAuthFailure();
      throw err;
    }

    const baseUrl = getApiBaseUrl().replace(/\/+$/, '');
    const refreshUrl = `${baseUrl}/api/v1/auth/refresh`;
    const requestId = generateRequestId();

    let res: Response;
    try {
      res = await fetch(refreshUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Request-Id': requestId,
        },
        body: JSON.stringify({ refreshToken: storedRefreshToken }),
      });
    } catch (netErr) {
      // Network failure / timeout on refresh:
      // Do NOT sign user out! Do NOT wipe anything!
      // Keep the session and surface the error.
      logger.warn('Network failure during token refresh; keeping offline session');
      throw netErr;
    }

    const responseRequestId = res.headers.get('X-Request-Id') || requestId;

    if (!res.ok) {
      let errorBody: { error?: { code?: string; message?: string } } | null = null;
      try {
        errorBody = await res.json();
      } catch {
        // ignore
      }

      const status = res.status;
      const errorCode = (errorBody?.error?.code as ApiErrorCode) || 'INTERNAL';
      const errorMessage = errorBody?.error?.message || 'Token refresh failed';

      // 401 UNAUTHENTICATED or 401 TOKEN_REUSED: end the session
      if (status === 401) {
        await endSessionDueToAuthFailure();
        throw new ApiError({
          code: errorCode,
          message: errorMessage,
          status: 401,
          requestId: responseRequestId,
        });
      }

      // If 429, 500, 503 or other non-auth server failure:
      // Do NOT sign the user out and do NOT wipe anything!
      let retryAfter: number | undefined;
      if (status === 429) {
        const retryHeader = res.headers.get('Retry-After');
        if (retryHeader) {
          const parsed = parseInt(retryHeader, 10);
          if (!Number.isNaN(parsed)) retryAfter = parsed;
        }
      }

      throw new ApiError({
        code: errorCode,
        message: errorMessage,
        status,
        retryAfter,
        requestId: responseRequestId,
      });
    }

    const json = (await res.json()) as { data: { accessToken: string; refreshToken: string } };
    const { accessToken, refreshToken } = json.data;

    // If logout occurred while refresh was in flight, discard the result
    if (startEpoch !== currentSessionEpoch) {
      throw new Error('Refresh discarded due to logout');
    }

    // Immediately rotate refresh token in secure storage
    await secureStore.setRefreshToken(refreshToken);

    // Update in-memory access token
    if (externalAccessTokenSetter) {
      externalAccessTokenSetter(accessToken);
    }

    return accessToken;
  })().finally(() => {
    activeRefreshPromise = null;
  });

  return activeRefreshPromise;
}

export const apiClient = {
  get<T = unknown>(endpoint: string, options?: RequestOptions) {
    return apiRequest<T>(endpoint, { ...options, method: 'GET' });
  },
  post<T = unknown>(endpoint: string, body?: unknown, options?: RequestOptions) {
    return apiRequest<T>(endpoint, { ...options, method: 'POST', body });
  },
  put<T = unknown>(endpoint: string, body?: unknown, options?: RequestOptions) {
    return apiRequest<T>(endpoint, { ...options, method: 'PUT', body });
  },
  patch<T = unknown>(endpoint: string, body?: unknown, options?: RequestOptions) {
    return apiRequest<T>(endpoint, { ...options, method: 'PATCH', body });
  },
  delete<T = unknown>(endpoint: string, options?: RequestOptions) {
    return apiRequest<T>(endpoint, { ...options, method: 'DELETE' });
  },
};

