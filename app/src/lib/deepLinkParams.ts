/**
 * ROTA — Deep Link Parameter Parser (Phase 10c & Decision 0031)
 * Pure helper for safely reading and validating one-time tokens from deep link route params.
 * Matches server format: ^[A-Za-z0-9_-]{1,128}$ (crypto.randomBytes(32).toString('base64url')).
 * Handles string, array (from Expo Router query params), undefined, empty strings, and malformed characters.
 * Never logs or prints tokens.
 */

export type TokenParamResult =
  | { status: 'missing' }
  | { status: 'empty' }
  | { status: 'invalid'; reason: 'bad_characters' | 'too_long' | 'too_short' }
  | { status: 'valid'; token: string };

/**
 * Validates whether a given raw token parameter represents a valid server one-time token.
 * Accepts string, string array (takes first), or undefined/null.
 */
export function parseTokenParam(rawToken: unknown): TokenParamResult {
  if (rawToken === undefined || rawToken === null) {
    return { status: 'missing' };
  }

  const candidate = Array.isArray(rawToken) ? rawToken[0] : rawToken;

  if (candidate === undefined || candidate === null) {
    return { status: 'missing' };
  }

  if (typeof candidate !== 'string') {
    return { status: 'invalid', reason: 'bad_characters' };
  }

  const trimmed = candidate.trim();

  if (trimmed.length === 0) {
    return { status: 'empty' };
  }

  if (trimmed.length > 128) {
    return { status: 'invalid', reason: 'too_long' };
  }

  if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) {
    return { status: 'invalid', reason: 'bad_characters' };
  }

  return { status: 'valid', token: trimmed };
}

/**
 * Convenience helper returning boolean validity.
 */
export function isValidTokenFormat(rawToken: unknown): boolean {
  return parseTokenParam(rawToken).status === 'valid';
}

const INVISIBLE_CHARS_RE = /[\u200B-\u200D\uFEFF\u00AD]/g;
const WRAP_BREAKS_RE = /[\r\n\t\u00A0]+/g;
const REDIRECT_PARAM_NAMES = ['q', 'url', 'u', 'target', 'redirect', 'dest'] as const;
const MAX_INVITE_PARSE_DEPTH = 3;

function stripWrappingPunctuation(value: string): string {
  return value
    .trim()
    .replace(/^[<("']+/, '')
    .replace(/[.,;:!?)'">]+$/g, '');
}

function normalizeInviteCandidate(rawInput: string): string {
  const withoutBreaks = rawInput
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(WRAP_BREAKS_RE, '')
    .trim();
  const spaceless = withoutBreaks.replace(/ +/g, '');
  const looksLikeUrlOrTokenQuery =
    /^(?:https?:\/\/|rota:\/\/|https?%3a%2f%2f|rota%3a%2f%2f)/i.test(spaceless) ||
    /(?:^|[?&]|%3f|%26)token(?:=|%3d)/i.test(spaceless) ||
    /\/l\/invite/i.test(spaceless);

  if (looksLikeUrlOrTokenQuery) {
    return stripWrappingPunctuation(spaceless);
  }
  return stripWrappingPunctuation(withoutBreaks);
}

function parseQueryParams(querySection: string): Map<string, string> {
  const params = new Map<string, string>();
  const cleanQuery = querySection.replace(/^[?&]+/, '');
  if (!cleanQuery) {
    return params;
  }

  for (const part of cleanQuery.split('&')) {
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    const rawKey = eqIdx === -1 ? part : part.slice(0, eqIdx);
    const rawValue = eqIdx === -1 ? '' : part.slice(eqIdx + 1);
    let key = rawKey;
    let value = rawValue;
    try {
      key = decodeURIComponent(rawKey);
    } catch {
      // Keep raw key if malformed
    }
    try {
      value = decodeURIComponent(rawValue);
    } catch {
      // Keep raw value so parseTokenParam rejects malformed characters deterministically
    }
    const lowerKey = key.toLowerCase();
    if (!params.has(lowerKey)) {
      params.set(lowerKey, value);
    }
  }
  return params;
}

function parseInviteLinkRecursive(rawInput: string, depth: number): TokenParamResult {
  if (rawInput.trim().length === 0) {
    return { status: 'empty' };
  }

  const candidate = normalizeInviteCandidate(rawInput);
  if (candidate.length === 0) {
    return { status: 'empty' };
  }

  // Handle fully URL-encoded URLs (e.g. https%3A%2F%2F...%3Ftoken%3D...)
  if (
    depth < MAX_INVITE_PARSE_DEPTH &&
    (/^(?:https?|rota)%3a%2f%2f/i.test(candidate) ||
      (!candidate.includes('?') && /%3ftoken%3d/i.test(candidate)))
  ) {
    try {
      const decoded = decodeURIComponent(candidate);
      if (decoded !== candidate) {
        return parseInviteLinkRecursive(decoded, depth + 1);
      }
    } catch {
      return { status: 'invalid', reason: 'bad_characters' };
    }
  }

  // Extract query string cleanly without making any network calls or trusting pasted hosts
  const qIndex = candidate.indexOf('?');
  if (qIndex !== -1) {
    const afterQuestion = candidate.slice(qIndex + 1);
    const hashIndex = afterQuestion.indexOf('#');
    const querySection = hashIndex === -1 ? afterQuestion : afterQuestion.slice(0, hashIndex);
    const params = parseQueryParams(querySection);

    if (params.has('token')) {
      const tokenVal = params.get('token') ?? '';
      if (tokenVal.trim().length === 0) {
        return { status: 'missing' };
      }
      return parseTokenParam(tokenVal);
    }

    if (depth < MAX_INVITE_PARSE_DEPTH) {
      for (const redirectKey of REDIRECT_PARAM_NAMES) {
        const nested = params.get(redirectKey);
        if (nested) {
          const nestedResult = parseInviteLinkRecursive(nested, depth + 1);
          if (nestedResult.status === 'valid') {
            return nestedResult;
          }
        }
      }
    }

    return { status: 'missing' };
  }

  // Bare query string without '?' (e.g. token=... or &token=...)
  if (/^(?:&)?token=/i.test(candidate)) {
    const params = parseQueryParams(candidate);
    const tokenVal = params.get('token') ?? '';
    if (tokenVal.trim().length === 0) {
      return { status: 'missing' };
    }
    return parseTokenParam(tokenVal);
  }

  // URL or path lacking any query/token parameter
  if (candidate.includes('://') || /^https?:\/\//i.test(candidate) || candidate.startsWith('/')) {
    return { status: 'missing' };
  }

  return parseTokenParam(candidate);
}

/**
 * Extracts and validates an invite token from a pasted HTTPS link, wrapped email link,
 * Google/Gmail redirect URL, URL-encoded link, rota:// deep link, query string, or raw token.
 * Only the extracted token is returned; pasted hosts are never contacted. Never logs tokens.
 */
export function parseInviteLinkInput(rawInput: string): TokenParamResult {
  return parseInviteLinkRecursive(rawInput, 0);
}
