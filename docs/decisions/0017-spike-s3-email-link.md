# 0017: Spike S3 Emailed HTTPS Link Opens App via rota:// Custom Scheme

Status: proposed
Date: 2026-10-21 (updated 2026-10-22)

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

## Live Test Results (Observed on Physical Android Phone)

Testing was conducted on a physical Android phone running the EAS development build (compiled 21 October 2026), connected to the local development server (`npx expo start`), using the Android Gmail app.

| Criterion | Expected Behavior | Observed on Device | Result |
|---|---|---|---|
| **(a) Email inbox arrival** | Arrives in inbox or spam within standard SMTP delivery delay | Arrived in inbox, not spam, within about 2 minutes of the send | **PASS** |
| **(b) Link tappability in Gmail** | HTTPS URL is highlighted and clickable in the Android Gmail app | The email has an "Open in Rota" button and the full URL as text; link is tappable in the Gmail app | **PASS** |
| **(c) Landing page opens** | Tapping link opens mobile browser (Chrome) at `https://<landing>/l/magic?token=...` | The landing page opened on the phone and showed "Opening the Rota app on your device", the "Open Rota" button, and the message "If nothing happens, the Rota app may not be installed on this phone" | **PASS** |
| **(d) Automatic scheme redirect** | Browser executes `window.location.replace('rota://...')` without blocking or security warning | After a few seconds the page moved into the app on its own, without tapping the button. Observed by Angel by opening the landing page link directly on the phone, not screen-recorded | **PASS** |
| **(e) Open Rota button fallback** | Tapping "Open Rota" opens the Rota app if auto-redirect was blocked | Angel did not tap the button because automatic redirect executed first. Not tested separately | **NOT TESTED** |
| **(f) App opens on /spike-s3 screen** | Rota launches to `/spike-s3` with `token` present (first 4 characters matching) | Screenshot confirmed: route `/spike-s3`, incoming URL `rota://spike-s3?token=spike-s3-demo-token`, token status `present`, first 4 characters `"spik"`. Full token not displayed. Observed with the app open and connected, tapping "Open in Rota" in the email | **PASS** |
| **(g) Behavior when app fully closed** | Custom scheme cold-start opens the app and navigates to the target screen | Swiped away from recent apps (not force stopped). After tapping the email link, the Expo development launcher appeared. Whether the token reached the `/spike-s3` screen after that was not confirmed | **PARTIAL, NOT CONFIRMED** |
| **(h) Behavior in development build** | Deep link opens route directly or shows dev launcher prompt (record behavior) | The development launcher appears on a cold start. This is expected in a development build and is not expected in a production build. A production build was not tested | **OBSERVED (expected dev build behavior, not a pass or fail)** |

### Additional Observations & Architecture Notes

- **Desktop Browser Behavior**: On a desktop browser the "Open Rota" button does nothing, as expected (no mobile app installed). This is not a defect.
- **Stand-in Landing Page**: The landing page was hosted on a throwaway Vercel project (`rota-link-spike`) as a stand-in. The real route `/l/magic` moves to the API domain on the deployed backend. Android App Links stay out of scope (PRD section 8.2).
- **Custom Scheme in APK**: The scheme `"rota"` was already compiled into the installed build (added 19 October, build made 21 October), so no new EAS build was needed.
- **Email Transport**: Email was sent with Nodemailer over Gmail SMTP using an app password, which matches decision D-06.

---

## Consequences for the PRD (proposed, not applied)

- **FR-LINK-01**: FR-LINK-01 and its acceptance criteria hold as written: HTTPS landing page, redirect to `rota://`, visible "Open Rota" button.
- **Proposal (Landing page notice timing)**: Show the "app may not be installed" message only after a short delay (about 2 seconds) or hide it when the page loses focus, because it currently shows even when the app is about to open.
- **Proposal (Cold-start retest)**: Retest the cold start, including whether the token survives, on a production or preview build before sign-off. Add it to the Milestone 0 follow-up list next to the S2 cold-start item.
- **Proposal (Fallback button test)**: Test the "Open Rota" fallback button separately in Milestone 1 when the real invite and magic-link routes are built.
- *(Note: Do not edit `docs/PRD.md` or `AGENTS.md` at this stage per N-20).*
