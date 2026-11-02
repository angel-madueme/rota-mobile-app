/**
 * ROTA — Secure Logging & Redaction Utility
 * Enforces Rule N-03 and Security Checklist §4:
 * Never log tokens, passwords, or Authorization headers.
 */

const SENSITIVE_KEYS = new Set([
  'password',
  'newpassword',
  'token',
  'refreshtoken',
  'accesstoken',
  'authorization',
  'bearer',
  'secret',
]);

/**
 * Recursively deep-redacts sensitive fields (passwords, tokens, auth headers)
 * from objects, strings, arrays, or query URLs before logging.
 */
export function redact<T>(data: T): T {
  if (data === null || data === undefined) {
    return data;
  }

  if (typeof data === 'string') {
    let str: string = data as string;
    // Redact Bearer tokens in strings
    str = str.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]');
    // Redact token query parameters in URLs (e.g. ?token=abc or &token=abc)
    str = str.replace(/([?&](?:token|refreshToken|accessToken)=)[^&\s]+/gi, '$1[REDACTED]');
    return str as unknown as T;
  }

  if (Array.isArray(data)) {
    return data.map((item) => redact(item)) as unknown as T;
  }

  if (typeof data === 'object') {
    const redactedObj: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      const lowerKey = key.toLowerCase();
      if (SENSITIVE_KEYS.has(lowerKey)) {
        redactedObj[key] = '[REDACTED]';
      } else if (typeof value === 'object' && value !== null) {
        redactedObj[key] = redact(value);
      } else if (typeof value === 'string') {
        redactedObj[key] = redact(value);
      } else {
        redactedObj[key] = value;
      }
    }
    return redactedObj as T;
  }

  return data;
}

export const logger = {
  info(message: string, meta?: unknown) {
    if (meta !== undefined) {
      console.log(redact(message), redact(meta));
    } else {
      console.log(redact(message));
    }
  },

  warn(message: string, meta?: unknown) {
    if (meta !== undefined) {
      console.warn(redact(message), redact(meta));
    } else {
      console.warn(redact(message));
    }
  },

  error(message: string, meta?: unknown) {
    if (meta !== undefined) {
      console.error(redact(message), redact(meta));
    } else {
      console.error(redact(message));
    }
  },

  debug(message: string, meta?: unknown) {
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      if (meta !== undefined) {
        console.debug(redact(message), redact(meta));
      } else {
        console.debug(redact(message));
      }
    }
  },
};

