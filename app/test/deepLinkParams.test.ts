/**
 * ROTA — Deep Link Parameter Parser Unit Tests (Phase 10c & Decision 0031)
 * Table-driven tests verifying token extraction and validation from route params.
 * Server format: ^[A-Za-z0-9_-]{1,128}$ (crypto.randomBytes(32).toString('base64url')).
 * Never logs or prints tokens.
 */

import {
  parseTokenParam,
  isValidTokenFormat,
  parseInviteLinkInput,
} from '../src/lib/deepLinkParams';

describe('deepLinkParams (parseTokenParam & isValidTokenFormat)', () => {
  describe('1. Missing / Nil Values', () => {
    it('returns missing for undefined', () => {
      expect(parseTokenParam(undefined)).toEqual({ status: 'missing' });
      expect(isValidTokenFormat(undefined)).toBe(false);
    });

    it('returns missing for null', () => {
      expect(parseTokenParam(null)).toEqual({ status: 'missing' });
      expect(isValidTokenFormat(null)).toBe(false);
    });

    it('returns missing for empty array', () => {
      expect(parseTokenParam([])).toEqual({ status: 'missing' });
      expect(isValidTokenFormat([])).toBe(false);
    });
  });

  describe('2. Empty / Whitespace Tokens', () => {
    it('returns empty for empty string', () => {
      expect(parseTokenParam('')).toEqual({ status: 'empty' });
      expect(isValidTokenFormat('')).toBe(false);
    });

    it('returns empty for whitespace-only string', () => {
      expect(parseTokenParam('   ')).toEqual({ status: 'empty' });
      expect(parseTokenParam('\t\n')).toEqual({ status: 'empty' });
      expect(isValidTokenFormat('   ')).toBe(false);
    });

    it('returns empty for array containing empty string', () => {
      expect(parseTokenParam([''])).toEqual({ status: 'empty' });
      expect(isValidTokenFormat([''])).toBe(false);
    });
  });

  describe('3. Valid Tokens (Server Format ^[A-Za-z0-9_-]{1,128}$)', () => {
    it('accepts a valid standard alphanumeric token', () => {
      const token = 'abc123XYZ';
      expect(parseTokenParam(token)).toEqual({ status: 'valid', token });
      expect(isValidTokenFormat(token)).toBe(true);
    });

    it('accepts standard server 43-character base64url token', () => {
      // 32 random bytes in base64url produces 43 chars
      const serverToken = 'k3Y_8m2P-9wX1Z0aBCdefGhIjKLmnOPqrstUVwxyz12';
      expect(serverToken.length).toBe(43);
      expect(parseTokenParam(serverToken)).toEqual({
        status: 'valid',
        token: serverToken,
      });
      expect(isValidTokenFormat(serverToken)).toBe(true);
    });

    it('accepts tokens containing hyphens and underscores', () => {
      const token = 'token-with_hyphen_and_underscore';
      expect(parseTokenParam(token)).toEqual({ status: 'valid', token });
      expect(isValidTokenFormat(token)).toBe(true);
    });

    it('trims leading and trailing whitespace from an otherwise valid token', () => {
      const token = 'validToken123';
      expect(parseTokenParam(`  ${token}  `)).toEqual({
        status: 'valid',
        token,
      });
      expect(isValidTokenFormat(`  ${token}  `)).toBe(true);
    });

    it('extracts and validates the first element when param is an array', () => {
      const token = 'firstTokenInArray';
      expect(parseTokenParam([token, 'secondToken'])).toEqual({
        status: 'valid',
        token,
      });
      expect(isValidTokenFormat([token, 'secondToken'])).toBe(true);
    });

    it('accepts maximum allowed length (128 characters)', () => {
      const maxToken = 'a'.repeat(128);
      expect(parseTokenParam(maxToken)).toEqual({
        status: 'valid',
        token: maxToken,
      });
      expect(isValidTokenFormat(maxToken)).toBe(true);
    });
  });

  describe('4. Invalid Characters & Length', () => {
    it('rejects tokens exceeding 128 characters', () => {
      const tooLongToken = 'a'.repeat(129);
      expect(parseTokenParam(tooLongToken)).toEqual({
        status: 'invalid',
        reason: 'too_long',
      });
      expect(isValidTokenFormat(tooLongToken)).toBe(false);
    });

    it('rejects tokens with internal spaces', () => {
      expect(parseTokenParam('bad token')).toEqual({
        status: 'invalid',
        reason: 'bad_characters',
      });
      expect(isValidTokenFormat('bad token')).toBe(false);
    });

    it('rejects tokens with special punctuation/symbols', () => {
      const badChars = ['token@email', 'token!bad', 'token#1', 'token$cents', 'token+plus', 'token=equals'];
      for (const bad of badChars) {
        expect(parseTokenParam(bad)).toEqual({
          status: 'invalid',
          reason: 'bad_characters',
        });
        expect(isValidTokenFormat(bad)).toBe(false);
      }
    });

    it('rejects non-string values gracefully', () => {
      expect(parseTokenParam(12345)).toEqual({
        status: 'invalid',
        reason: 'bad_characters',
      });
      expect(parseTokenParam({})).toEqual({
        status: 'invalid',
        reason: 'bad_characters',
      });
      expect(isValidTokenFormat({})).toBe(false);
    });
  });

  describe('5. parseInviteLinkInput real-world email & redirect pastes', () => {
    // Realistic 43-char server token (crypto.randomBytes(32).toString('base64url')) with letters, digits, _ and -
    const emailToken = 'lPB081qO_hBhWsMaKkoPa8fCtTgbJmUj5Sukx-cM7o0';
    const emailUrl = `https://rota-api-g0ec.onrender.com/l/invite?token=${emailToken}`;

    it('extracts 43-char token from exact email link, surrounding whitespace, and trailing newline', () => {
      expect(emailToken.length).toBe(43);
      expect(parseInviteLinkInput(emailUrl)).toEqual({ status: 'valid', token: emailToken });
      expect(parseInviteLinkInput(`   ${emailUrl}   `)).toEqual({ status: 'valid', token: emailToken });
      expect(parseInviteLinkInput(`${emailUrl}\n`)).toEqual({ status: 'valid', token: emailToken });
      expect(parseInviteLinkInput(`${emailUrl}\r\n`)).toEqual({ status: 'valid', token: emailToken });
    });

    it('extracts token when Gmail text wrapping inserts line breaks, spaces, or soft breaks', () => {
      const bareBreak =
        'https://rota-api-g0ec.onrender.com/l/in\nvite?token=lPB081qO_hBhWsMaKkoPa\n8fCtTgbJmUj5Sukx-cM7o0';
      const crlfSpaceWrap =
        'https://rota-api-g0ec.onrender.com/l/in\r\n vite?token=lPB081qO_hBhWsMaKkoPa\r\n 8fCtTgbJmUj5Sukx-cM7o0';
      const tokenSpaceWrap =
        'https://rota-api-g0ec.onrender.com/l/invite?token=lPB081qO_hBhWsMaKkoPa 8fCtTgbJmUj5Sukx-cM7o0';
      const zeroWidthWrap =
        'https://rota-api-g0ec.onrender.com/l/invite?token=lPB081qO_hBhWsMaKkoPa\u200B8fCtTgbJmUj5Sukx-cM7o0';

      expect(parseInviteLinkInput(bareBreak)).toEqual({ status: 'valid', token: emailToken });
      expect(parseInviteLinkInput(crlfSpaceWrap)).toEqual({ status: 'valid', token: emailToken });
      expect(parseInviteLinkInput(tokenSpaceWrap)).toEqual({ status: 'valid', token: emailToken });
      expect(parseInviteLinkInput(zeroWidthWrap)).toEqual({ status: 'valid', token: emailToken });
    });

    it('strips trailing full stop or comma punctuation copied with the link', () => {
      expect(parseInviteLinkInput(`${emailUrl}.`)).toEqual({ status: 'valid', token: emailToken });
      expect(parseInviteLinkInput(`${emailUrl},`)).toEqual({ status: 'valid', token: emailToken });
      expect(parseInviteLinkInput(`<${emailUrl}>.`)).toEqual({ status: 'valid', token: emailToken });
    });

    it('handles URL-encoded token, URL-encoded full URL, and Google/Gmail redirect links without connecting to any pasted host', () => {
      const encodedTokenUrl = `https://rota-api-g0ec.onrender.com/l/invite?token=${encodeURIComponent(emailToken)}`;
      const encodedFullUrl = encodeURIComponent(emailUrl);
      const googleRedirectQ = `https://www.google.com/url?q=${encodeURIComponent(emailUrl)}&source=gmail&ust=1797292051495000`;
      const googleRedirectUrl = `https://www.google.com/url?url=${encodeURIComponent(emailUrl)}`;

      expect(parseInviteLinkInput(encodedTokenUrl)).toEqual({ status: 'valid', token: emailToken });
      expect(parseInviteLinkInput(encodedFullUrl)).toEqual({ status: 'valid', token: emailToken });
      expect(parseInviteLinkInput(googleRedirectQ)).toEqual({ status: 'valid', token: emailToken });
      expect(parseInviteLinkInput(googleRedirectUrl)).toEqual({ status: 'valid', token: emailToken });
    });

    it('accepts rota:// deep link and raw token containing underscore and hyphen', () => {
      expect(parseInviteLinkInput(`rota://invite?token=${emailToken}`)).toEqual({
        status: 'valid',
        token: emailToken,
      });
      expect(parseInviteLinkInput(emailToken)).toEqual({ status: 'valid', token: emailToken });
    });

    it('still rejects truly invalid text, missing tokens, and bad characters', () => {
      expect(parseInviteLinkInput('   ').status).toBe('empty');
      expect(parseInviteLinkInput('https://rota-api-g0ec.onrender.com/l/invite').status).toBe('missing');
      expect(parseInviteLinkInput('https://rota-api-g0ec.onrender.com/l/invite?token=').status).toBe('missing');
      expect(parseInviteLinkInput('https://www.google.com/url?q=https%3A%2F%2Fexample.com').status).toBe('missing');
      expect(parseInviteLinkInput('https://rota-api-g0ec.onrender.com/l/invite?token=bad!tok').status).toBe('invalid');
      expect(parseInviteLinkInput('not a valid link').status).toBe('invalid');
    });
  });

  describe('6. Simulated phone runtime (broken URL and URLSearchParams)', () => {
    const emailToken = 'lPB081qO_hBhWsMaKkoPa8fCtTgbJmUj5Sukx-cM7o0';
    const emailUrl = `https://rota-api-g0ec.onrender.com/l/invite?token=${emailToken}`;
    const gmailWrapped =
      'https://rota-api-g0ec.onrender.com/l/in\r\n vite?token=lPB081qO_hBhWsMaKkoPa\r\n 8fCtTgbJmUj5Sukx-cM7o0';
    const googleRedirect = `https://www.google.com/url?q=${encodeURIComponent(emailUrl)}&source=gmail`;
    const deepLink = `rota://invite?token=${emailToken}`;

    it('parses all invite shapes when global URL and URLSearchParams throw', () => {
      const originalURL = globalThis.URL;
      const originalURLSearchParams = globalThis.URLSearchParams;
      (globalThis as unknown as { URL: unknown }).URL = function ThrowingURL() {
        throw new TypeError('URL is not supported');
      };
      (globalThis as unknown as { URLSearchParams: unknown }).URLSearchParams =
        function ThrowingURLSearchParams() {
          throw new TypeError('URLSearchParams is not implemented');
        };

      try {
        expect(parseInviteLinkInput(emailUrl)).toEqual({ status: 'valid', token: emailToken });
        expect(parseInviteLinkInput(gmailWrapped)).toEqual({ status: 'valid', token: emailToken });
        expect(parseInviteLinkInput(googleRedirect)).toEqual({ status: 'valid', token: emailToken });
        expect(parseInviteLinkInput(deepLink)).toEqual({ status: 'valid', token: emailToken });
        expect(parseInviteLinkInput(emailToken)).toEqual({ status: 'valid', token: emailToken });
      } finally {
        globalThis.URL = originalURL;
        globalThis.URLSearchParams = originalURLSearchParams;
      }
    });

    it('parses all invite shapes when global URL returns undefined searchParams', () => {
      const originalURL = globalThis.URL;
      const originalURLSearchParams = globalThis.URLSearchParams;
      (globalThis as unknown as { URL: unknown }).URL = function PartialURL() {
        return { searchParams: undefined };
      };
      (globalThis as unknown as { URLSearchParams: unknown }).URLSearchParams = undefined;

      try {
        expect(parseInviteLinkInput(emailUrl)).toEqual({ status: 'valid', token: emailToken });
        expect(parseInviteLinkInput(gmailWrapped)).toEqual({ status: 'valid', token: emailToken });
        expect(parseInviteLinkInput(googleRedirect)).toEqual({ status: 'valid', token: emailToken });
        expect(parseInviteLinkInput(deepLink)).toEqual({ status: 'valid', token: emailToken });
        expect(parseInviteLinkInput(emailToken)).toEqual({ status: 'valid', token: emailToken });
      } finally {
        globalThis.URL = originalURL;
        globalThis.URLSearchParams = originalURLSearchParams;
      }
    });
  });
});
