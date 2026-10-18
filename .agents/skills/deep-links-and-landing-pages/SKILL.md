---
name: deep-links-and-landing-pages
description: Use when building the HTTPS landing pages under /l/*, the emailed invite, magic link, verification, and reset links, the rota:// deep link handling in the app, or the payment return flow in Rota.
---

# Skill: Deep links and landing pages

| | |
|---|---|
| Rules to read first | `.agents/rules/security.md` (section 5), `.agents/rules/mobile-app.md` (sections 3, 10, 11), `.agents/rules/backend-architecture.md` (section 4) |
| PRD | FR-LINK-01, FR-AUTH-05, FR-AUTH-07, FR-TEAM-02, FR-TEAM-03, FR-BILL-05 (return page), FR-PUSH-04 (notification routes), section 14.3 |
| Related skills | `auth-and-sessions` (the API calls the links lead to), `push-notifications` (tap routes) |
| Blocked by | **SPIKE S3** (an emailed HTTPS link opens the app on Angel's phone) |
| Milestone | M0 (spike), M1 to M2, M5 (pay return) |

## Why HTTPS pages (and not `rota://` in the email)

Gmail and most email apps do not turn a custom-scheme link like `rota://invite` into something you can tap. A normal `https://` link always works. So every emailed link points to a small page on **our API domain**. That page then sends the phone to `rota://...`, which opens the app.

Android App Links (verified domain association) would be a cleaner upgrade. They are out of scope for this version.

## The one rule

**The landing page never uses up a token.** It only passes the token to the app. Email scanners and link previews open links automatically, and they must not burn a one-time token. Only the app's API call consumes it (see `auth-and-sessions`).

## Step 0: SPIKE S3

Before building auth, prove on Angel's phone, with real output:

1. Send a real email (Nodemailer, SMTP) containing an `https://<api-domain>/l/magic?token=...` link.
2. Open it in Gmail on the phone. Does the browser open the page, and does the app open?
3. Does the automatic redirect work, or does the browser require a tap on the **Open Rota** button? (Browsers can block automatic redirects to custom schemes without a user tap. That is why the button exists.)
4. Does it work when the app is closed, in the background, and open?
5. What happens if the app is not installed? (The page shows the short message.)
6. Is the deployed API reachable from the phone? (Free-tier hosting may be asleep. Check the first-request delay.)
7. Which query parameters does Flutterwave append when it redirects back after payment, and is `tx_ref` among them? (Ask this in SPIKE S1 too. The pay-return page below depends on it.)

Save findings in a decision record. If it fails, stop and report (N-18).

## Step 1: The routes (PRD section 11)

| Route | Used for | Params the page accepts |
|---|---|---|
| `GET /l/invite` | Invite link | `token`, and `email` (for prefilling) |
| `GET /l/magic` | Magic link | `token` |
| `GET /l/reset` | Password reset | `token` |
| `GET /l/pay-return` | Return from the payment checkout | `tx_ref` (the payment attempt id) |

Deep link routes in the app: `invite`, `magic`, `reset`, `pay-return` (and, for notification taps, `shift/:id`, `swap/:id`, `billing`).

**PRD gap, ask Angel (do not invent a route, N-16):** the email **verification** link (FR-AUTH-07) has no landing route listed. Recommended: reuse `/l/magic` and have `POST /auth/magic-link/verify` accept both `MAGIC` and `VERIFY_EMAIL` tokens (the endpoint already "also verifies the email"). Record Angel's decision.

## Step 2: The landing page (verified)

This code was run against these checks: a valid token gives a page with the right `rota://` link and strict headers; a token containing `"><script>` is rejected and never echoed; an email containing markup is dropped; the pay-return page ignores the provider's status parameters and builds the link from `tx_ref` only; bad or missing parameters give a plain error page.

```ts
import { randomBytes } from 'node:crypto';
import express from 'express';

export type LandingRoute = 'invite' | 'magic' | 'reset' | 'pay-return';

// Strict shapes. Anything else is rejected and never echoed back.
const TOKEN = /^[A-Za-z0-9_-]{43}$/;        // 32 random bytes in base64url
const ATTEMPT_ID = /^[A-Za-z0-9_-]{21}$/;   // nanoid default length
const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

export function deepLink(scheme: string, route: LandingRoute, params: Record<string, string>): string {
  const qs = new URLSearchParams(params).toString();
  return `${scheme}://${route}?${qs}`;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function landingPage(deep: string, nonce: string): string {
  const safe = esc(deep);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Open Rota</title></head><body>
<h1>Opening Rota</h1>
<p><a id="open" href="${safe}">Open Rota</a></p>
<p>If nothing happens, make sure the Rota app is installed on this phone, then tap the button.</p>
<script nonce="${nonce}">window.location.href = document.getElementById('open').getAttribute('href');</script>
</body></html>`;
}

export function errorPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Link not valid</title></head><body><h1>This link is not valid</h1><p>Open the Rota app and try again.</p></body></html>`;
}

export function landingRouter(scheme: string) {
  const r = express.Router();
  const send = (res: express.Response, status: number, html: (nonce: string) => string) => {
    const nonce = randomBytes(16).toString('base64');
    res.status(status)
      .set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
             'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'` })
      .send(html(nonce));
  };
  for (const route of ['magic', 'reset', 'invite'] as const) {
    r.get(`/l/${route}`, (req, res) => {
      const token = String(req.query.token ?? '');
      if (!TOKEN.test(token)) return send(res, 400, () => errorPage());
      const params: Record<string, string> = { token };
      const email = String(req.query.email ?? '');
      if (route === 'invite' && email && EMAIL.test(email)) params.email = email; // prefill only; the server still checks on accept
      send(res, 200, (n) => landingPage(deepLink(scheme, route, params), n));
    });
  }
  r.get('/l/pay-return', (req, res) => {
    const ref = String(req.query.tx_ref ?? '');                 // tx_ref is the payment attempt id
    if (!ATTEMPT_ID.test(ref)) return send(res, 400, () => errorPage());
    send(res, 200, (n) => landingPage(deepLink(scheme, 'pay-return', { attemptId: ref }), n)); // status params from the provider are ignored
  });
  return r;
}

if (process.argv[1]?.endsWith('landing.ts')) {
  const app = express(); app.use(landingRouter('rota'));
  const server = app.listen(0, async () => {
    const base = `http://127.0.0.1:${(server.address() as any).port}`;
    const tok = randomBytes(32).toString('base64url');
    const get = async (p: string) => { const r = await fetch(base + p); return { status: r.status, body: await r.text(), h: r.headers }; };
    let r = await get(`/l/magic?token=${tok}`);
    console.log('valid magic    ->', r.status, r.body.includes(`rota://magic?token=${tok}`), '| no-store:', r.h.get('cache-control'), '| referrer:', r.h.get('referrer-policy'));
    r = await get(`/l/invite?token=${tok}&email=sam%40example.com`);
    console.log('invite+email   ->', r.status, r.body.includes('email=sam%40example.com'));
    r = await get(`/l/magic?token=${encodeURIComponent('"><script>alert(1)</script>')}`);
    console.log('xss attempt    ->', r.status, 'echoed:', r.body.includes('alert(1)'));
    r = await get(`/l/invite?token=${tok}&email=${encodeURIComponent('"><img src=x onerror=alert(1)>@x.co')}`);
    console.log('xss in email   ->', r.status, 'echoed:', r.body.includes('onerror'), '| has email param:', r.body.includes('email='));
    r = await get(`/l/pay-return?status=successful&tx_ref=ATTEMPT1234567890abcd&transaction_id=999`);
    console.log('pay-return     ->', r.status, r.body.includes('rota://pay-return?attemptId=ATTEMPT1234567890abcd'), 'status param ignored:', !r.body.includes('successful'));
    r = await get(`/l/pay-return?tx_ref=short`);
    console.log('bad attempt id ->', r.status);
    r = await get(`/l/reset`);
    console.log('missing token  ->', r.status);
    server.close();
  });
}
```

Rules this code follows:

- **Strict allow-list.** Tokens must be 43 characters of base64url. Attempt ids must be 21 characters. Anything else is rejected and never printed back. This prevents script injection into the page.
- The HTML is minimal, escapes every value it prints, and uses a per-request nonce for its one script (no `unsafe-inline`).
- Headers: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, and a strict `Content-Security-Policy`.
- A visible **Open Rota** button works even when the browser blocks the automatic redirect, plus the short "make sure the app is installed" message.
- **Never log the full URL.** Log the route and the outcome only (redaction rules in `security.md`).
- No database access, no token lookup, no state change.
- Style the pages simply, with Angel's design system colors if tokens are available. Do not invent a look.
- The `email` parameter is **only for prefilling** the app's sign-up form. The server still checks the email on accept (FR-TEAM-03), so a tampered value gains nothing.

## Step 3: Building the emailed links (server)

One helper builds every link from `PUBLIC_BASE_URL` (never from a request header):

```ts
// pattern
const link = (route: 'invite' | 'magic' | 'reset', params: Record<string, string>) =>
  `${config.PUBLIC_BASE_URL}/l/${route}?${new URLSearchParams(params)}`;
```

- Invite links include `token` and the invited `email`. The Owner's "copy invite link" button gets the same link.
- Magic, verification, and reset links include only `token`.
- The payment redirect URL given to the provider is `${PUBLIC_BASE_URL}/l/pay-return`. The provider appends its own parameters. The page reads only `tx_ref`.
- Emails go out through the `emails` queue.

## Step 4: The app

Setup (check the pinned Expo SDK docs for exact syntax):

- Set `scheme` to `rota` in the app config (`APP_SCHEME` on the server is the same value).
- Use Expo Router file routes `invite`, `magic`, `reset`, `pay-return` so `rota://invite?token=...` lands on the matching screen with the parameters.
- Test **cold start** (app closed), **background**, and **foreground**. Do all three on the phone.

Handling each link:

| Link | App behavior |
|---|---|
| `magic` (also email verification) | Call `POST /auth/magic-link/verify` with the token. On success store both tokens in secure store and go to the main app. A used token shows a clear "link already used" screen |
| `reset` | Show the reset screen with the token in memory. On submit call `POST /auth/password-reset/confirm`. Used token: clear error |
| `invite`, logged out | Keep the token (and email) as a **pending invite in `expo-secure-store`**, because the user will leave the app to open the verification email and the app may restart. Show sign-up with the email **prefilled and locked**, or log in. After the email is verified and the user is signed in, resume the pending invite: call `POST /invites/accept` and land in the team with the invited role. Clear it after accept, after a failure, and on logout |
| `invite`, logged in | Show "Join <team> as <role>?" then call `POST /invites/accept`. If the account email differs from the invited email, show a clear error and offer to switch accounts |
| `invite`, bad token | Clear error screen. No data leak: do not show team names or emails for a failed invite |
| `pay-return` | Go to the billing result screen for `attemptId`. It **polls** `GET /teams/:teamId/billing/attempts/:attemptId` for up to 2 minutes, then shows "Still confirming. We will notify you." It never decides success |

Safety rules:

- Treat every link parameter as untrusted. Validate its shape before using it (same patterns as the server).
- Remove the token from the screen's parameters after reading it (replace the route) so it does not linger in navigation state.
- Never log tokens. Never store them in AsyncStorage. A pending invite token may only live in `expo-secure-store` (N-10), and is deleted as soon as it is used, fails, expires, or the user logs out.
- Another app on the phone can register the same `rota://` scheme (deep link hijacking). The defense is that tokens are single-use, short-lived, and need the server call to be used. Write this in `SECURITY.md`.

## Things that go wrong

| Trap | Fix |
|---|---|
| Landing page consumes the token | It must not touch the database at all |
| A raw `rota://` link in an email | Always the HTTPS page |
| Echoing query values into HTML | Allow-list patterns, escape, nonce CSP |
| Building links from the request `Host` header | Use `PUBLIC_BASE_URL` |
| Relying on the automatic redirect | Always show the button |
| Trusting the provider's status in the pay-return URL | Ignore it. The server decides by webhook |
| Invite email prefill treated as proof | The server checks the email on accept |
| Deep link works only when the app is closed | Test all three states |
| Free-tier API asleep during the spike | Note the delay, use the uptime ping |
| Logging full URLs | Log the route only |

## Tests to write

- Server: each landing route with a valid input returns 200 with the right `rota://` link and security headers; bad or missing parameters return a plain error page and echo nothing; injection attempts are not reflected; the page never changes database state (a test with a spy on the database client).
- Server: link builder uses `PUBLIC_BASE_URL`; invite links carry the email; magic and reset links do not.
- Server: the pay-return page ignores `status` and other provider parameters.
- App: unit tests for link parameter validation and route mapping.
- Phone checklist (record pass, fail, or not run): invite as new user, invite as existing user, expired invite, magic link, reset link, verification link, pay return, each from cold start, background, and foreground.

## Evidence to put in your report

The S3 spike record with real findings (including whether the redirect was automatic or needed the tap), real test output, and the filled-in phone checklist.

## Done when

- An emailed link works end to end on Angel's phone in all three app states.
- No landing page touches tokens or the database, and none reflects input.
- Invite sign-up locks the email, and a different account cannot accept the invite.
