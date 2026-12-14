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

/**
 * Extracts and validates an invite token from a pasted HTTPS link, rota:// deep link,
 * query string, or raw token string. Never logs tokens.
 */
export function parseInviteLinkInput(rawInput: string): TokenParamResult {
  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return { status: 'empty' };
  }

  let extractedToken: string | null = null;

  try {
    const parsedUrl = new URL(trimmed);
    const paramToken = parsedUrl.searchParams.get('token');
    if (paramToken !== null) {
      extractedToken = paramToken;
    } else if (trimmed.includes('://') || /^https?:\/\//i.test(trimmed)) {
      return { status: 'missing' };
    }
  } catch {
    const queryMatch = trimmed.match(/(?:^|[?&])token=([^&#\s]*)/i);
    if (queryMatch) {
      try {
        extractedToken = decodeURIComponent(queryMatch[1]);
      } catch {
        return { status: 'invalid', reason: 'bad_characters' };
      }
    } else if (trimmed.includes('://') || trimmed.startsWith('/')) {
      return { status: 'missing' };
    }
  }

  if (extractedToken !== null) {
    return parseTokenParam(extractedToken);
  }

  return parseTokenParam(trimmed);
}
