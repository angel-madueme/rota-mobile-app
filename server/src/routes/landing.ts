import { Router, Request, Response } from 'express';
import { config } from '../config/env.js';

export const landingRouter = Router();

// Rota one-time secret tokens are 32 bytes base64url (43 characters).
// Valid URL-safe token pattern: [A-Za-z0-9_-], bounded between 1 and 128 characters.
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Pure helper to build the target deep link URL from pathname and search query string.
 * Enforces:
 * 1. Fixed route names (magic, login, reset, invite) - never derived from untrusted input.
 * 2. Strict token validation: character set [A-Za-z0-9_-] and length <= 128.
 * 3. Dropping invalid, odd, or oversized tokens (e.g. containing &, #, spaces, or 5000 chars).
 * 4. encodeURIComponent encoding.
 * 5. Guaranteeing only a single parameter (?token=...) is ever carried.
 */
export function buildRedirectUrl(pathname: string, search: string, scheme: string = 'rota'): string {
  const cleanScheme = scheme.trim() || 'rota';
  const cleanPath = (pathname || '').replace(/\/+$/, '').toLowerCase();
  const params = new URLSearchParams(search);
  const rawToken = params.get('token');
  const token = rawToken ? rawToken.trim() : '';
  const isValidToken = Boolean(token && TOKEN_PATTERN.test(token));

  if (cleanPath.endsWith('/magic') || cleanPath.endsWith('/invite')) {
    const targetRoute = cleanPath.endsWith('/invite') ? 'invite' : 'magic';
    if (isValidToken) {
      return `${cleanScheme}://${targetRoute}?token=${encodeURIComponent(token)}`;
    }
    // Per Decisions 0022 & 0039: tokenless or invalid token on /l/magic or /l/invite opens sign-in screen
    return `${cleanScheme}://login`;
  }

  if (cleanPath.endsWith('/invite')) {
    if (isValidToken) {
      return `${cleanScheme}://invite?token=${encodeURIComponent(token)}`;
    }
    // Per Decision 0022: tokenless or invalid token on /l/invite opens the app on the sign-in screen
    return `${cleanScheme}://login`;
  }

  if (cleanPath.endsWith('/reset')) {
    if (isValidToken) {
      return `${cleanScheme}://reset?token=${encodeURIComponent(token)}`;
    }
    return `${cleanScheme}://reset`;
  }

  return '';
}

export function createLandingJs(scheme: string): string {
  const safeScheme = JSON.stringify(scheme || 'rota');
  return `(function () {
  'use strict';
  var scheme = ${safeScheme};
  var TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

  var params = new URLSearchParams(window.location.search);
  var rawToken = params.get('token');
  var token = rawToken ? rawToken.trim() : '';
  var isValidToken = Boolean(token && TOKEN_PATTERN.test(token));
  var pathname = (window.location.pathname || '').replace(/\\/+$/, '').toLowerCase();

  var rotaUrl = '';
  if (pathname.endsWith('/magic')) {
    if (isValidToken) {
      rotaUrl = scheme + '://magic?token=' + encodeURIComponent(token);
    } else {
      // Per Decision 0022: tokenless /l/magic opens the app on the sign-in screen
      rotaUrl = scheme + '://login';
    }
  } else if (pathname.endsWith('/invite')) {
    if (isValidToken) {
      rotaUrl = scheme + '://invite?token=' + encodeURIComponent(token);
    } else {
      // Per Decision 0022: tokenless /l/invite opens the app on the sign-in screen
      rotaUrl = scheme + '://login';
    }
  } else if (pathname.endsWith('/invite')) {
    if (isValidToken) {
      rotaUrl = scheme + '://invite?token=' + encodeURIComponent(token);
    } else {
      // Per Decisions 0022 & 0039: tokenless or invalid /l/invite opens app sign-in screen
      rotaUrl = scheme + '://login';
    }
  } else if (pathname.endsWith('/reset')) {
    if (isValidToken) {
      rotaUrl = scheme + '://reset?token=' + encodeURIComponent(token);
    } else {
      rotaUrl = scheme + '://reset';
    }
  }

  var btn = document.getElementById('open-btn');
  if (btn && rotaUrl) {
    btn.setAttribute('href', rotaUrl);
  }

  var notice = document.getElementById('fallback-note');
  var timer = null;
  if (notice) {
    // 2-second delay per Decision 0017 and PRD FR-LINK-01
    timer = setTimeout(function () {
      if (!document.hidden) {
        notice.style.display = 'block';
      }
    }, 2000);

    window.addEventListener('blur', function () {
      if (timer) clearTimeout(timer);
      notice.style.display = 'none';
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (timer) clearTimeout(timer);
        notice.style.display = 'none';
      }
    });
  }

  if (rotaUrl) {
    try {
      window.location.replace(rotaUrl);
    } catch (e) {
      // Automatic redirect blocked by browser; user can tap "Open Rota" button
    }
  }
})();
`;
}

export const LANDING_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Opening Rota</title>
  <style>
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background-color: #F7FBFC;
      color: #0F172A;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 24px;
      -webkit-font-smoothing: antialiased;
    }
    .card {
      background: #FFFFFF;
      max-width: 440px;
      width: 100%;
      border-radius: 16px;
      padding: 36px 28px;
      border: 1px solid #E2E8F0;
      box-shadow: 0 4px 6px -1px rgba(15, 23, 42, 0.05), 0 2px 4px -2px rgba(15, 23, 42, 0.05);
      text-align: center;
    }
    h1 {
      font-size: 22px;
      font-weight: 700;
      margin-bottom: 12px;
      color: #0F172A;
      line-height: 1.3;
    }
    p {
      font-size: 15px;
      line-height: 1.5;
      color: #64748B;
      margin-bottom: 28px;
    }
    .btn {
      display: inline-block;
      width: 100%;
      padding: 14px 20px;
      background-color: #0EACCC;
      color: #FFFFFF;
      text-decoration: none;
      font-size: 16px;
      font-weight: 600;
      border-radius: 8px;
      transition: background-color 0.15s ease;
    }
    .btn:hover, .btn:active {
      background-color: #0C8FA8;
    }
    .fallback-note {
      font-size: 13px;
      line-height: 1.4;
      color: #64748B;
      margin-top: 24px;
      margin-bottom: 0;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>Opening Rota</h1>
    <p>Opening the Rota app on your device...</p>
    <a id="open-btn" class="btn" href="#">Open Rota</a>
    <p id="fallback-note" class="fallback-note" style="display: none;">If nothing happens, the Rota app may not be installed on this phone.</p>
  </div>
  <script src="/l/landing.js"></script>
</body>
</html>`;

function sendHtml(_req: Request, res: Response) {
  res.status(200)
    .set({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex',
    })
    .send(LANDING_HTML);
}

landingRouter.get('/invite', sendHtml);
landingRouter.get('/magic', sendHtml);
landingRouter.get('/reset', sendHtml);
landingRouter.get('/invite', sendHtml);

landingRouter.get('/landing.js', (_req: Request, res: Response) => {
  res.status(200)
    .set({
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex',
    })
    .send(createLandingJs(config.APP_SCHEME));
});
