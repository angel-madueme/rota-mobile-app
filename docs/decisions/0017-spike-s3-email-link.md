# 0017: Spike S3 Emailed HTTPS Link Opens App via rota:// Custom Scheme

Status: proposed
Date: 2026-10-21

## Problem
PRD section 13 (SPIKE S3) and AGENTS.md section 19 define SPIKE S3 to de-risk deep links and emailed magic links on Android:
1. "Can an emailed link open the app via HTTPS redirect to custom scheme rota:// on Android without Google Play Console or Digital Asset Links?" (PRD section 13, line 884)
2. "Emailed link -> HTTPS landing page -> custom scheme rota:// -> opens the app. Does Android Chrome or the default email app block the redirect or show a scary warning? Does Angel's phone open the app?" (PRD section 13, line 1204)
3. De-risk whether the custom scheme `rota://` requires a new EAS build or works with the installed development build.

## What Was Done

### 1. Scheme & EAS Development Build Audit
- Inspected `app/app.json`:
  - `"scheme": "rota"` is declared on line 8.
- Git history audit (`git log -p app/app.json`):
  - `"scheme": "rota"` was introduced in commit `34d31a0` (*chore(app): scaffold Expo React Native skeleton*) on Mon Oct 19 04:40:43 2026.
  - The installed EAS development build for Spike S2 was compiled on Wed Oct 21 2026 (commits `d3c01bc` and `35f2d25`).
- **Conclusion**:
  - The `rota://` custom scheme intent-filter was already compiled into the `AndroidManifest.xml` of the existing EAS development build installed on Angel's phone.
  - **No new EAS development build is required** to test `rota://` deep linking. The existing APK can handle custom scheme URLs directly.

### 2. Email Dispatcher (`server`)
- Configured `nodemailer` (`10.1.7`) and `@types/nodemailer` (`8.0.2`) pinned in `server/package.json`.
- Added SMTP environment variable schema to `server/src/config/env.ts` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` marked `.optional()`) and added empty templates to `server/.env.example`.
- Created pure helper module `server/src/lib/email/spike-link-email.ts`:
  - `buildMagicLink(baseUrl, token)`: URL-encodes tokens, rejects non-HTTPS base URLs.
  - `maskEmail(email)`: masks recipient addresses for privacy in logs (`de***@example.com`).
  - `buildSpikeEmail(link)`: formats both text and HTML emails containing the landing page URL.
- Created CLI dispatch script `server/src/scripts/spike-s3-send-email.ts` (npm script `spike:s3:send`):
  - Supports `--to`, `--base-url`, and `--dry-run`.
  - Enforces `https://` base URLs.
  - Runs `transporter.verify()` to validate SMTP credentials before dispatch.
  - Logs masked recipient, email subject, and link; logs `'SMTP_PASS:  set'` without ever printing secrets.
- 10 automated unit tests in `server/test/spike-link-email.test.ts` passing.

### 3. Vercel Landing Page (`spikes/s3-link-landing/`)
- Created throwaway landing page in `spikes/s3-link-landing/`:
  - `api/magic.js`: serverless function serving `/l/magic`.
  - `vercel.json`: rewrites `/l/magic` to `/api/magic`.
  - Reads `token` query param and attempts client-side redirect to `rota://spike-s3?token=<encodedToken>`.
  - Renders a visible **Open Rota** button linking to the same `rota://` URL if automatic redirect is blocked.
  - Renders fallback message: *"If nothing happens, the Rota app may not be installed on this phone"*.
  - Logs request arrival and whether a token was present; never logs token values.
  - `README.md` documents deployment instructions for Vercel project `rota-link-spike` and notes that Deployment Protection must be disabled.
- Android App Links (`assetlinks.json`) are deliberately omitted (out of scope per PRD).

### 4. App Screen & Navigation (`app`)
- Created `app/src/app/spike-s3.tsx` (route `/spike-s3`):
  - Uses `Linking.useURL()` from `expo-linking` to capture incoming custom scheme URLs.
  - Uses `useLocalSearchParams<{ token?: string }>()` and `usePathname()` from `expo-router`.
  - Displays route path, full incoming URL, and token status (`present` with only first 4 characters, or `missing`). Full token is never printed.
- Added dev-only link to `/spike-s3` on HomeScreen (`app/src/app/index.tsx`) under `__DEV__`.

---

## Live Test Plan & Results Table

Testing to be conducted on a physical Android phone running the EAS development build with the local dev server running (`npx expo start`).

| Criterion | Expected Behavior | Observed on Device | Result |
|---|---|---|---|
| **(a) Email inbox arrival** | Arrives in inbox or spam within standard SMTP delivery delay (record inbox vs spam and delay) | Pending physical test | **NOT YET TESTED** |
| **(b) Link tappability in Gmail** | HTTPS URL is highlighted and clickable in the Android Gmail app | Pending physical test | **NOT YET TESTED** |
| **(c) Landing page opens** | Tapping link opens mobile browser (Chrome) at `https://<landing>/l/magic?token=...` | Pending physical test | **NOT YET TESTED** |
| **(d) Automatic scheme redirect** | Browser executes `window.location.replace('rota://...')` without blocking or security warning | Pending physical test | **NOT YET TESTED** |
| **(e) Open Rota button fallback** | Tapping "Open Rota" opens the Rota app if auto-redirect was blocked | Pending physical test | **NOT YET TESTED** |
| **(f) App opens on /spike-s3 screen** | Rota launches to `/spike-s3` with `token` present (first 4 characters matching) | Pending physical test | **NOT YET TESTED** |
| **(g) Behavior when app fully closed** | Custom scheme cold-start opens the app and navigates to the target screen | Pending physical test | **NOT YET TESTED** |
| **(h) Behavior in development build** | Deep link opens route directly or shows dev launcher prompt (record behavior) | Pending physical test | **NOT YET TESTED** |

---

## Consequences for the PRD (proposed, not applied)

*(This section will be filled after physical phone testing is completed. No changes applied to `docs/PRD.md` or `AGENTS.md` at this stage.)*
