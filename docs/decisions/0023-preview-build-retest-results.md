# 0023: Preview Build Retest Results for Cold-Start Push and Deep Links

Status: accepted
Date: 2026-10-28

## Problem

Milestone 0 follow-up items (decision records 0016 and 0017, PRD Q-11, and Milestone 1 gate in PRD Section 18) left two unverified items from development-client testing:
1. **Cold-start push delivery (S2 / Q-11)**: On the EAS development build, push notifications to a swiped-away app failed to appear on the test phone. Whether this was caused by the Expo development launcher or Android/OEM battery management remained unproven (Q-11).
2. **Cold-start deep-link token survival (S3)**: On the EAS development build, tapping an emailed link with the app closed displayed the Expo development launcher rather than routing directly to the target screen.
3. **Landing page fallback & notice timing**: Validating the visible "Open Rota" fallback button and the 2-second delayed notice on the permanent landing pages (`/l/*`) required the deployed backend routes from Milestone 1 Phase 8.

Per decision 0020, an EAS preview build (standalone APK) was built to execute these retests before beginning Phase 9 (client screens).

## Retest Execution and Configuration

- **Date**: 2026-10-28.
- **Build**: EAS `preview` profile, standalone Android APK.
  - EAS Build ID: `69083566-1307-4d95-902e-7e262a1fa2d8`.
  - App commit: `a9643ef` (branch `milestone-1-preview-build-prep`).
  - Server commit: `a2f0b87` (merged into `main` as `90de575`).
  - Live API: `https://rota-api-g0ec.onrender.com`.
  - Email transport: Live Brevo SMTP via Nodemailer.
- **Device**: One physical Android phone, with Chrome and the Android Gmail app.
- **App state**: The previously installed EAS development build was uninstalled prior to testing to ensure no launcher or cache interference.

## Observed Results

### 1. Cold-Start Push Delivery & Tap Routing (S2 / Q-11)
- **Execution**: Rota was closed by swiping it away completely from the Android recent apps tray (not force stopped). Test pushes were dispatched from the server targeting the app's Expo push token.
- **Results**:
  - **Unrestricted battery setting**: Push notification arrived in the Android notification shade immediately. Tapping the notification launched Rota directly into the `/spike-push` screen and displayed the tap entry in the log. **Result: YES (PASS)**.
  - **Optimized battery setting (Android default)**: Push notification arrived in the notification shade immediately. Tapping it opened the app directly on the push screen and logged the tap. **Result: YES (PASS)**.
- **Resolution of Q-11**: The swiped-away delivery failure in Spike S2 was caused by the Expo development client launcher, not OS battery optimization. Standalone APK delivery succeeds under standard Android default settings.

### 2. Cold-Start Deep-Link Token Survival (S3)
- **Execution**: App was swiped away from recent apps. Links were tapped from Gmail and Chrome.
- **Results**:
  - `GET /l/magic?token=<43-char-token>`: App opened on `/magic` diagnostic screen displaying `Token Present: Yes` and `Token Length: 43 characters`. **Result: YES (PASS)**.
  - `GET /l/reset?token=<43-char-token>`: App opened on `/reset` diagnostic screen displaying `Token Present: Yes` and `Token Length: 43 characters`. **Result: YES (PASS)**.
  - `GET /l/magic` (no token parameter): App opened on `/login` diagnostic screen displaying `Token Present: No` and `Token Length: 0 characters` per decision 0022. **Result: YES (PASS)**.
  - Real verification email dispatched from live Render server via Brevo: Tapping "Verify Email" in the Gmail app opened `/magic` with token present and 43 characters. **Result: YES (PASS)**.

### 3. Open Rota Button and Delayed Fallback Notice
- **Execution**: Landing pages were opened in mobile Chrome.
- **Results**:
  - Chrome presented its native prompt: *"Continue to Rota?"*.
  - Tapping the visible **Open Rota** button opened the app directly.
  - The notice *"If nothing happens, the Rota app may not be installed on this phone"* remained hidden initially and displayed only after the 2-second delay per decision 0017. **Result: YES (PASS)**.

## Summary Table

| Test Item | Scenario | Expected Behavior | Observed Result | Status |
|---|---|---|---|---|
| **S2 / Q-11** | Cold-start push (Unrestricted battery) | Notification arrives with app swiped away; tap opens push screen | Delivered to shade; tap routed to `/spike-push` | **PASS** |
| **S2 / Q-11** | Cold-start push (Optimized battery default) | Notification arrives with app swiped away; tap opens push screen | Delivered to shade; tap routed to `/spike-push` | **PASS** |
| **S3** | Cold-start `/l/magic` with 43-char token | App opens to `/magic`, token present, length 43 | Opened directly on `/magic`, 43 chars | **PASS** |
| **S3** | Cold-start `/l/reset` with token | App opens to `/reset`, token present, length 43 | Opened directly on `/reset`, 43 chars | **PASS** |
| **0022** | Cold-start `/l/magic` without token | App opens to `/login`, token absent | Opened directly on `/login`, 0 chars | **PASS** |
| **S3** | Real Brevo verification email in Gmail | Emailed link opens app on `/magic` with token | Opened directly on `/magic`, 43 chars | **PASS** |
| **0017** | Fallback button & delayed notice | Chrome prompt, button opens app, 2s notice delay | Button opens app; notice delayed 2s | **PASS** |

## Decision

No onboarding battery prompt is added, because swiped-away push delivery worked under Android's default Optimized setting. This closes the proposal in decision 0016 that was never applied to the PRD. Revisit it if testers on other phone makers miss pushes.

## Limits of this Evidence

1. **Device Diversity**: Retest was conducted on a single physical Android device and OS version. Devices with highly aggressive proprietary OEM battery managers (such as Xiaomi MIUI/HyperOS, Huawei EMUI, or Samsung OneUI app suspension) have not been tested.
2. **Diagnostic Screen Scope**: The temporary diagnostic screens (`/login`, `/magic`, `/reset`) only inspect token presence and length; they do not perform cryptographic token validation or API redemption.

## Follow-ups and Consequences

1. **Phase 10 Replacement**: The temporary diagnostic screens are strictly diagnostic and will be replaced with full UI authentication screens in Phase 10.
2. **Preview Flag Cleanliness**: `EXPO_PUBLIC_ENABLE_SPIKES` was added to `eas.json` under `preview` only; it must never be set in any production profile or in the final submission build used for the evaluation demo.
3. **Environment Hygiene**: The old development client build was uninstalled from the phone.
4. **PRD Alignment**: PRD open question Q-11 and the Milestone 0 follow-up gates are marked resolved in PRD v1.7.
