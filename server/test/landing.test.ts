import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { sanitizeUrl } from '../src/lib/logger.js';
import { createLandingJs, buildRedirectUrl, TOKEN_PATTERN } from '../src/routes/landing.js';

describe('Phase 8: Landing Pages (/l/*) Tests', () => {
  describe('GET /l/magic', () => {
    it('returns 200 with required security headers and correct landing HTML', async () => {
      const res = await request(app).get('/l/magic');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['x-robots-tag']).toBe('noindex');

      // CSP must enforce script-src 'self'
      expect(res.headers['content-security-policy']).toContain("script-src 'self'");

      // HTML structure assertions
      expect(res.text).toContain('<!DOCTYPE html>');
      expect(res.text).toContain('<title>Opening Rota</title>');
      expect(res.text).toContain('<h1>Opening Rota</h1>');
      expect(res.text).toContain('<a id="open-btn" class="btn" href="#">Open Rota</a>');
      expect(res.text).toContain('<p id="fallback-note" class="fallback-note" style="display: none;">If nothing happens, the Rota app may not be installed on this phone.</p>');
      expect(res.text).toContain('<script src="/l/landing.js"></script>');

      // No inline scripts allowed
      expect(res.text).not.toMatch(/<script(?! src="\/l\/landing\.js")[\s\S]*?>/i);

      // No external resources (no Google Fonts, external CDNs, or images)
      expect(res.text).not.toContain('fonts.googleapis.com');
      expect(res.text).not.toContain('http://');
      expect(res.text).not.toContain('https://');
      expect(res.text).not.toContain('<img');
    });

    it('never reflects the token in the response body when query parameter is passed', async () => {
      const secretToken = 'super-secret-magic-token-xyz-9876543210';
      const res = await request(app).get(`/l/magic?token=${secretToken}`);

      expect(res.status).toBe(200);
      expect(res.text).not.toContain(secretToken);
    });

    it('does not reflect hostile script injection payloads in the response body', async () => {
      const hostilePayload = '"><script>alert("xss")</script>';
      const res = await request(app).get(`/l/magic?token=${encodeURIComponent(hostilePayload)}`);

      expect(res.status).toBe(200);
      expect(res.text).not.toContain('alert("xss")');
      expect(res.text).not.toContain('"><script>');
    });

    it('handles requests with trailing slashes (/l/magic/)', async () => {
      const res = await request(app).get('/l/magic/');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
    });
  });

  describe('GET /l/reset', () => {
    it('returns 200 with required security headers and correct landing HTML', async () => {
      const res = await request(app).get('/l/reset');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['x-robots-tag']).toBe('noindex');

      expect(res.text).toContain('<title>Opening Rota</title>');
      expect(res.text).toContain('<a id="open-btn" class="btn" href="#">Open Rota</a>');
      expect(res.text).toContain('<script src="/l/landing.js"></script>');
    });

    it('never reflects the password reset token in the response body', async () => {
      const resetToken = 'secret-password-reset-token-444455556666';
      const res = await request(app).get(`/l/reset?token=${resetToken}`);

      expect(res.status).toBe(200);
      expect(res.text).not.toContain(resetToken);
    });

    it('does not reflect hostile payloads in /l/reset', async () => {
      const hostilePayload = '"><img src=x onerror=alert(1)>';
      const res = await request(app).get(`/l/reset?token=${encodeURIComponent(hostilePayload)}`);

      expect(res.status).toBe(200);
      expect(res.text).not.toContain('onerror=alert');
    });

    it('handles requests with trailing slashes (/l/reset/)', async () => {
      const res = await request(app).get('/l/reset/');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
    });
  });

  describe('GET /l/landing.js', () => {
    it('serves the same-origin static script with 200 and required security headers', async () => {
      const res = await request(app).get('/l/landing.js');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/javascript/);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['x-robots-tag']).toBe('noindex');

      // Verify the script contains client-side URL parsing and token validation
      expect(res.text).toContain('new URLSearchParams(window.location.search)');
      expect(res.text).toContain("params.get('token')");
      expect(res.text).toContain('TOKEN_PATTERN');

      // Verify tokenless /l/magic opens app sign-in screen per Decision 0022
      expect(res.text).toContain("rotaUrl = scheme + '://login'");

      // Verify tokened /l/magic redirects to rota://magic?token=...
      expect(res.text).toContain("rotaUrl = scheme + '://magic?token=' + encodeURIComponent(token)");

      // Verify /l/reset redirection
      expect(res.text).toContain("rotaUrl = scheme + '://reset?token=' + encodeURIComponent(token)");
      expect(res.text).toContain("rotaUrl = scheme + '://reset'");

      // Verify 2-second delay for fallback note per Decision 0017 and PRD FR-LINK-01
      expect(res.text).toContain('2000');
      expect(res.text).toContain("notice.style.display = 'block'");

      // Verify window blur and visibility change handlers hide the notice
      expect(res.text).toContain("'blur'");
      expect(res.text).toContain("'visibilitychange'");
      expect(res.text).toContain("notice.style.display = 'none'");

      // Verify redirection call
      expect(res.text).toContain('window.location.replace(rotaUrl)');
    });

    it('createLandingJs respects custom schemes without code injection', () => {
      const customScript = createLandingJs('rotadev');
      expect(customScript).toContain('var scheme = "rotadev";');

      const injectionAttempt = createLandingJs('rota"; alert(1); var x="');
      expect(injectionAttempt).toContain('var scheme = "rota\\"; alert(1); var x=\\"";');
    });
  });

  describe('Redirect URL Builder and Token Validation (buildRedirectUrl)', () => {
    it('validates URL-safe base64url character set and bounds', () => {
      expect(TOKEN_PATTERN.test('valid-token_12345')).toBe(true);
      expect(TOKEN_PATTERN.test('a'.repeat(43))).toBe(true);
      expect(TOKEN_PATTERN.test('a'.repeat(128))).toBe(true);

      // Fails on lengths > 128
      expect(TOKEN_PATTERN.test('a'.repeat(129))).toBe(false);
      expect(TOKEN_PATTERN.test('a'.repeat(5000))).toBe(false);

      // Fails on illegal characters: &, #, spaces, punctuation
      expect(TOKEN_PATTERN.test('token&value')).toBe(false);
      expect(TOKEN_PATTERN.test('token#hash')).toBe(false);
      expect(TOKEN_PATTERN.test('token with space')).toBe(false);
      expect(TOKEN_PATTERN.test('token?query')).toBe(false);
      expect(TOKEN_PATTERN.test('token=equal')).toBe(false);
      expect(TOKEN_PATTERN.test('<script>')).toBe(false);
    });

    it('builds valid redirect with single token parameter for valid magic link', () => {
      const token = 'V1StGXR8_Z5jdHi6B-myT_g1iA1A-A_A12345678901';
      const redirect = buildRedirectUrl('/l/magic', `?token=${token}`, 'rota');
      expect(redirect).toBe(`rota://magic?token=${encodeURIComponent(token)}`);
      expect(redirect).not.toContain('&');
    });

    it('builds valid redirect with single token parameter for valid reset link', () => {
      const token = 'reset_token-ABC_123';
      const redirect = buildRedirectUrl('/l/reset', `?token=${token}`, 'rota');
      expect(redirect).toBe(`rota://reset?token=${encodeURIComponent(token)}`);
      expect(redirect).not.toContain('&');
    });

    it('drops extra query parameters so redirect only ever carries a single token parameter', () => {
      const search = '?token=valid_token&extra1=malicious&extra2=injected#fragment';
      const redirect = buildRedirectUrl('/l/magic', search, 'rota');
      expect(redirect).toBe('rota://magic?token=valid_token');
      expect(redirect).not.toContain('extra1');
      expect(redirect).not.toContain('extra2');
      expect(redirect).not.toContain('malicious');
      expect(redirect).not.toContain('fragment');
    });

    it('rejects tokens containing & and falls back to sign-in or plain reset without token', () => {
      const tokenWithAmpersand = encodeURIComponent('token&injected=true');
      const magicRedirect = buildRedirectUrl('/l/magic', `?token=${tokenWithAmpersand}`, 'rota');
      expect(magicRedirect).toBe('rota://login');

      const resetRedirect = buildRedirectUrl('/l/reset', `?token=${tokenWithAmpersand}`, 'rota');
      expect(resetRedirect).toBe('rota://reset');
    });

    it('rejects tokens containing # and falls back cleanly', () => {
      const tokenWithHash = encodeURIComponent('token#hashFragment');
      const magicRedirect = buildRedirectUrl('/l/magic', `?token=${tokenWithHash}`, 'rota');
      expect(magicRedirect).toBe('rota://login');

      const resetRedirect = buildRedirectUrl('/l/reset', `?token=${tokenWithHash}`, 'rota');
      expect(resetRedirect).toBe('rota://reset');
    });

    it('rejects tokens containing spaces and falls back cleanly', () => {
      const tokenWithSpaces = encodeURIComponent('token with spaces in it');
      const magicRedirect = buildRedirectUrl('/l/magic', `?token=${tokenWithSpaces}`, 'rota');
      expect(magicRedirect).toBe('rota://login');

      const resetRedirect = buildRedirectUrl('/l/reset', `?token=${tokenWithSpaces}`, 'rota');
      expect(resetRedirect).toBe('rota://reset');
    });

    it('rejects 5000-character oversized token values and falls back cleanly', () => {
      const hugeToken = 'a'.repeat(5000);
      const magicRedirect = buildRedirectUrl('/l/magic', `?token=${hugeToken}`, 'rota');
      expect(magicRedirect).toBe('rota://login');

      const resetRedirect = buildRedirectUrl('/l/reset', `?token=${hugeToken}`, 'rota');
      expect(resetRedirect).toBe('rota://reset');
    });

    it('tokenless /l/magic opens app sign-in screen (rota://login) per Decision 0022', () => {
      expect(buildRedirectUrl('/l/magic', '', 'rota')).toBe('rota://login');
      expect(buildRedirectUrl('/l/magic', '?foo=bar', 'rota')).toBe('rota://login');
    });

    it('tokenless /l/reset opens reset screen (rota://reset)', () => {
      expect(buildRedirectUrl('/l/reset', '', 'rota')).toBe('rota://reset');
    });

    it('enforces that route names are strictly fixed in the script and never taken from user input', () => {
      // Even if attacker attempts to pass ?route=admin or ?path=/evil
      const magicAttacker = buildRedirectUrl('/l/magic', '?route=admin&token=validToken', 'rota');
      expect(magicAttacker).toBe('rota://magic?token=validToken');

      const resetAttacker = buildRedirectUrl('/l/reset', '?route=admin&token=validToken', 'rota');
      expect(resetAttacker).toBe('rota://reset?token=validToken');

      // Unrecognized path produces empty string, not arbitrary redirection
      expect(buildRedirectUrl('/l/unrecognized', '?token=validToken', 'rota')).toBe('');
    });
  });

  describe('GET /l/invite and Unmounted Routes', () => {
    it('returns 200 static HTML with security headers for /l/invite?token=<valid> and never reflects the token', async () => {
      const validToken = 'V1StGXR8_Z5jdHi6B-myT_g1iA1A-A_A12345678901';
      const res = await request(app).get(`/l/invite?token=${validToken}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['x-robots-tag']).toBe('noindex');
      expect(res.text).toContain('<a id="open-btn" class="btn" href="#">Open Rota</a>');
      expect(res.text).toContain('If nothing happens, the Rota app may not be installed on this phone.');
      expect(res.text).toContain('<script src="/l/landing.js"></script>');
      expect(res.text).not.toContain(validToken);
      expect(res.text).not.toContain('rota://');
    });

    it('never reflects tokens containing HTML characters in /l/invite', async () => {
      const hostilePayload = '"><script>alert(1)</script>';
      const res = await request(app).get(`/l/invite?token=${encodeURIComponent(hostilePayload)}`);

      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['x-robots-tag']).toBe('noindex');
      expect(res.text).not.toContain(hostilePayload);
      expect(res.text).not.toContain('alert(1)');
    });

    it('handles tokenless /l/invite, builds rota://invite or rota://login fallback, and includes /invite branch in /l/landing.js', async () => {
      const noTokenRes = await request(app).get('/l/invite');
      expect(noTokenRes.status).toBe(200);
      expect(noTokenRes.headers['cache-control']).toBe('no-store');
      expect(noTokenRes.headers['referrer-policy']).toBe('no-referrer');
      expect(noTokenRes.headers['x-robots-tag']).toBe('noindex');

      const jsRes = await request(app).get('/l/landing.js');
      expect(jsRes.status).toBe(200);
      expect(jsRes.text).toContain("pathname.endsWith('/invite')");
      expect(jsRes.text).toContain('TOKEN_PATTERN');
      expect(jsRes.text).toContain("rotaUrl = scheme + '://invite?token=' + encodeURIComponent(token)");
      expect(jsRes.text).toContain("rotaUrl = scheme + '://login'");

      const validToken = 'V1StGXR8_Z5jdHi6B-myT_g1iA1A-A_A12345678901';
      expect(buildRedirectUrl('/l/invite', `?token=${validToken}`, 'rota')).toBe(
        `rota://invite?token=${encodeURIComponent(validToken)}`,
      );
      expect(buildRedirectUrl('/l/invite', '', 'rota')).toBe('rota://login');
      expect(buildRedirectUrl('/l/invite', `?token=${encodeURIComponent('bad<script>')}`, 'rota')).toBe(
        'rota://login',
      );
    });

    it('returns 404 for unknown routes under /l', async () => {
      const res = await request(app).get('/l/some-random-route');
      expect(res.status).toBe(404);
    });
  });

  describe('URL Sanitization / Log Redaction', () => {
    it('sanitizes ?token= in landing page URLs for request logging', () => {
      const magicUrl = '/l/magic?token=very-secret-token-value-123';
      expect(sanitizeUrl(magicUrl)).toBe('/l/magic?token=[REDACTED]');

      const resetUrl = '/l/reset?token=another-secret-reset-token-456&extra=1';
      expect(sanitizeUrl(resetUrl)).toBe('/l/reset?token=[REDACTED]&extra=1');
    });
  });
});
