# 0016: Spike S2 Android Push Notifications on EAS Development Build

Status: accepted
Date: 2026-10-20 (updated 2026-10-21)

## Problem
PRD section 13 (SPIKE S2) and AGENTS.md section 19 define SPIKE S2 to de-risk push notifications on Android before building application notification features:
1. "Does Expo push work with FCM credentials on the development build?" (AGENTS.md section 19)
2. "Android push needs Firebase Cloud Messaging credentials set up for the EAS build. Prove a real push reaches Angel's phone before building the notification features." (PRD section 13, line 883)
3. "Android push needs Firebase credentials in the EAS build and works end to end" (PRD section 13, line 1203)
4. Decision record 0003: Push notification ticket and receipt inspection flow.

## What was tried

### 1. Official Expo Documentation Review (read 2026-10-20)
- **Expo Push Setup Guide** (`https://docs.expo.dev/push-notifications/push-notifications-setup.md`):
  - *"To utilize Expo push notification service, you must configure your app by installing a set of libraries, implement functions to handle notifications, and set up credentials for Android and iOS."* (paraphrased, not verbatim)
  - *"expo-notifications library is used to request a user's permission and to obtain the ExpoPushToken for sending push notifications."* (paraphrased, not verbatim)
  - *"expo-constants is used to get the projectId value from the app config."* (paraphrased, not verbatim)
  - Recommends obtaining project ID via `Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId`.

- **FCM V1 Credentials Guide** (`https://docs.expo.dev/push-notifications/fcm-credentials.md`):
  - *"Configure the google-services.json file in your project. Download it from the Firebase Console and place it at the root of your project directory."* (paraphrased, not verbatim)
  - *"This file is required for your Android app to be registered with FCM. You may commit this file to your repository since it contains public-facing identifiers from your Firebase project."* (paraphrased, not verbatim)
  - Service Account Private Key: *"Add the JSON file to your version source control's ignore file (for example, .gitignore) to avoid committing it to your repository since it contains sensitive data."* (paraphrased, not verbatim)

- **Sending Notifications & Push Receipts** (`https://docs.expo.dev/push-notifications/sending-notifications.md`):
  - *"To fetch the push receipts, send a POST request to https://exp.host/--/api/v2/push/getReceipts. The request body must be a JSON object with a field name ids that is an array of ticket ID strings"* (paraphrased, not verbatim)
  - *"We recommend checking push receipts 15 minutes after sending your push notifications. While push receipts are often available much sooner, a 15-minute window gives the Expo push notification service a comfortable amount of time to make the receipts available to you."* (paraphrased, not verbatim)
  - Additional security: *"You can require any push requests to be sent with a valid access token before we will deliver them to your users... Otherwise, pass in the header 'Authorization': 'Bearer ${accessToken}' with any requests to our push API."* (paraphrased, not verbatim)

### 2. Client Setup (`app`)
- Installed `expo-notifications` (`~58.1.5`) and verified `expo-constants` (`~58.0.12`) via `npx expo install`.
- Configured `app/app.json`:
  - Added `"expo-notifications"` to `plugins`.
  - Added `"googleServicesFile": "./google-services.json"` under `android`.
  - Linked EAS project ID (`e5e5d8e1-c8e0-46db-9b12-265ef1f7555d`).
  - Verified package name remains locked at `"com.angel.rota"`.
- Created `app/eas.json` with a `"development"` profile:
  - `"developmentClient": true`
  - `"distribution": "internal"`
  - `"android": { "buildType": "apk" }`
- Added `expo-dev-client` (`~58.0.14`): Missed in the initial setup; EAS build prompted for it, and it was added to `app/package.json` and committed.
- Created dedicated test screen at `app/src/app/spike-push.tsx`:
  - Configured foreground notification behavior via `Notifications.setNotificationHandler`.
  - Configured Android notification channels (`SHIFT_CHANGES`, `SWAPS`, `BILLING`, `default`) via `Notifications.setNotificationChannelAsync`.
  - Requests notification runtime permissions and retrieves `ExpoPushToken` using `Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId`.
  - Renders the push token inside a selectable input container so it can be copied without logging to console.
  - Listens for incoming foreground notifications (`addNotificationReceivedListener`) and notification tap responses (`addNotificationResponseReceivedListener` and cold-start `getLastNotificationResponseAsync`).
  - Added route navigation button on `app/src/app/index.tsx` visible when `__DEV__` is true.
  - Per N-15, plain React Native defaults are used since design system tokens are not yet ported to React Native in `/app`.

### 3. Server Script & Pure Parser (`server`)
- Implemented pure ticket and receipt parsing in `server/src/lib/expo-push/push-parser.ts`:
  - `parsePushTicketResponse`: parses `id` from successful ticket or extracts `details.error` (e.g. `DeviceNotRegistered`).
  - `parsePushReceiptResponse`: checks receipt status `ok` or extracts error codes.
  - `maskPushToken`: ensures tokens are never printed or logged with more than 12 characters (e.g. `Exponent...`).
  - `parsePushSendArgs`: parses CLI arguments with npm forwarding support and `--dry-run` flag.
- 17 automated unit tests in `server/test/expo-push.test.ts` passing.
- Created `server/src/scripts/spike-s2-send-push.ts` (npm script `spike:s2:send`):
  - Sends a push notification to Expo's Push API (`https://exp.host/--/api/v2/push/send`) via native `fetch` (no new dependencies).
  - Passes optional `EXPO_ACCESS_TOKEN` if present in environment variables.
  - Supports `--dry-run` to validate arguments, mask tokens, and exit before network activity.
  - Prints ticket ID and masked token (`Exponent...`).
  - Waits 30 seconds and checks push receipts at `https://exp.host/--/api/v2/push/getReceipts`, proving the ticket-and-receipt inspection flow from decision record 0003.

## Live Test Results (Observed on Physical Android Phone)

Testing was conducted on a physical Android phone running the EAS development build (APK), with target token `Exponent...`.

### Delivery and Interaction Results Table

| Test Scenario | App State | Sends | Ticket Status | Receipt Status (after 30s) | Observed on Device | Result |
|---|---|---|---|---|---|---|
| **Server Ticket & Receipt Inspection** | N/A (Server protocol) | 4 | `ok` (HTTP 200) | `ok` (Delivered to FCM) | Four dispatches verified end-to-end | **PASS** |
| **Foreground Delivery** | App open on screen | 1 | `ok` (HTTP 200) | `ok` (Delivered to FCM) | Notification received immediately, rendered in Received Notifications list (`FOREGROUND`, route `shift/spike-s2-test-shift`) | **PASS** |
| **Background Delivery & Tap Routing** | App minimized in recent apps | 1 | `ok` (HTTP 200) | `ok` (Delivered to FCM) | Appeared in system notification shade. Tapping opened push spike screen and displayed a "Tapped" entry | **PASS** |
| **Cold Start Delivery** | App swiped away from recent apps | 2 | `ok` (HTTP 200) | `ok` (Delivered to FCM) | No notification appeared on the phone | **PARTIAL (FAIL on this device in dev build, cause unproven)** |

### Detailed Observations

1. **Server Side Ticket and Receipt (PASS)**:
   - Four sends through `spike:s2:send` each returned HTTP 200, ticket status `ok`, and after a 30s wait returned receipt status `ok` (confirmed delivered to FCM).
   - This proves the ticket-and-receipt flow from decision record 0003 end to end.
   - `EXPO_ACCESS_TOKEN` was unset in `server/.env` and the default unauthenticated Expo Push API worked as documented. An earlier HTTP 401 "bearer token is invalid" error was caused by a bad `EXPO_ACCESS_TOKEN` value in `server/.env`; clearing it fixed the issue. Note: only set it if enhanced push security is turned on.

2. **Foreground Delivery (PASS)**:
   - Notification was received while the app was open.
   - Successfully displayed in the Received Notifications list (`FOREGROUND`, payload route `shift/spike-s2-test-shift`).

3. **Background Delivery & Tap Routing (PASS)**:
   - With the app minimized in the recent apps tray, the notification appeared in the Android notification shade.
   - Tapping the notification opened the push spike screen, and the list showed a "Tapped" entry.

4. **Cold Start Delivery (PARTIAL - NOT DELIVERED on this phone in dev build)**:
   - With the app swiped away from recent apps, two separate test dispatches were executed. Both returned ticket status `ok` and receipt status `ok`.
   - However, no notification appeared on the phone.
   - Before the retest, Angel checked: notifications on for the app, battery set to no restrictions, autostart on where available, and did not use Force stop.
   - The root cause is **unproven**. Leading hypotheses (unverified):
     1. The phone's manufacturer kills swiped-away apps and blocks FCM delivery to them.
     2. A development-build limitation.
   - Not yet tested on a production or preview build. Marked **PARTIAL** (FAIL on this phone in a dev build, cause unproven).

### Short Notes

- **`expo-dev-client` setup**: Missed in the original setup. EAS prompted for it, and it was added and committed afterwards.
- **Push Token Selection**: Long-press copy of the push token did not work on the phone (token was read from a screenshot). Note a small "Share token" button as a possible later improvement.
- **Device Details**: Phone brand and Android version: not confirmed, leave as "unrecorded".

## Security Rule Evaluation: `google-services.json`
- `.agents/rules/security.md` Section 9 ("Secrets and logging") and Rule N-03 mandate:
  > "No secrets in the repo or the app. Config comes from environment variables... A secret, token, password, or full provider payload appears in a log, a Sentry event, a response, or the repo."
- `security.md` does not mention `google-services.json` by name.
- Official Expo documentation confirms:
  > "This file is required for your Android app to be registered with FCM. You may commit this file to your repository since it contains public-facing identifiers from your Firebase project." (paraphrased, not verbatim)
- In contrast, the Firebase Admin SDK private key JSON (`*-adminsdk-*.json`) contains sensitive credentials and must **never** be committed.
- Angel checked `google-services.json`, confirmed that it contains only public client configuration and no private key, and committed it to the repository (`app/google-services.json`, commit `45347f8`).

## Success Criteria Evaluation

| Criterion | Source | Target | Status | Evidence / Notes |
|---|---|---|---|---|
| **Expo push with FCM credentials on development build** | AGENTS.md section 19 | Confirm Expo push works with FCM credentials on development build | **PASS (Foreground & Background) / PARTIAL (Cold Start)** | Push notifications successfully received and tapped in foreground and background on physical Android EAS development build. Cold start delivery failed (cause unproven). |
| **Android push credentials set up for EAS build** | PRD section 13 (line 883) | Set up FCM credentials for EAS build and prove a real push reaches phone | **PASS** | `app/google-services.json` committed, FCM credentials set up for EAS build, and real push notifications delivered to Angel's phone. |
| **End-to-end push delivery to physical phone** | PRD section 13 (line 1203) | Android push needs Firebase credentials in the EAS build and works end to end | **PARTIAL** | Foreground and background notifications delivered and tapped successfully. Swiped-away cold start not delivered on this phone in dev build (cause unproven). |
| **Push ticket and receipt inspection** | Decision record 0003 & Skill Step 0 | Server retrieves ticket ID and polls push receipt from Expo service | **PASS** | Multiple live dispatches with `spike:s2:send` returned HTTP 200, valid ticket ID, and receipt status `ok` after 30s. Covered by 17 passing unit tests in `server/test/expo-push.test.ts`. |

## What was NOT Verified
1. **Cold Start Push on Swiped-Away App**: Failed to deliver on this physical device in a dev build (cause unproven).
2. **Production / Preview Build Behavior**: Delivery to killed apps has not yet been tested on an optimized production APK or preview build.
3. **Device / OEM Matrix**: Tested on a single device with unrecorded brand/OS version; behavior across OEM skins (MIUI, OneUI, EMUI, etc.) remains unverified.

## Consequences for the PRD (proposed, not applied)
1. **User Onboarding Guidance**: Onboarding should tell users to allow background activity for Rota on phones that kill swiped-away apps.
2. **Cold Start Retest Milestone Gate**: Push delivery to a killed app must be retested on a production or preview build on the real phone before the milestone is signed off. Add this to the Milestone 0 follow-up list.
3. **Access Token Requirement**: Expo Push API accepts unauthenticated requests by default; `EXPO_ACCESS_TOKEN` is only required if enhanced push security is toggled on in the Expo project settings.
4. **Receipt Polling Latency**: Official Expo documentation notes that while receipts are often available within seconds, Expo recommends checking up to 15 minutes after dispatch. The background maintenance job for receipt inspection should be scheduled accordingly.
5. **No Direct PRD/AGENTS Edits**: PRD v1.2 and AGENTS.md remain untouched per N-20; a PRD v1.3 pass will cover these later.
