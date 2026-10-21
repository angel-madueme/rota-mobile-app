# 0016: Spike S2 Android Push Notifications on EAS Development Build

Status: accepted
Date: 2026-10-20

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
  - Verified package name remains locked at `"com.angel.rota"`.
- Created `app/eas.json` with a `"development"` profile:
  - `"developmentClient": true`
  - `"distribution": "internal"`
  - `"android": { "buildType": "apk" }`
- Created dedicated test screen at `app/src/app/spike-push.tsx`:
  - Configured foreground notification behavior via `Notifications.setNotificationHandler`.
  - Configured Android notification channels (`SHIFT_CHANGES`, `SWAPS`, `BILLING`, `default`) via `Notifications.setNotificationChannelAsync`.
  - Requests notification runtime permissions and retrieves `ExpoPushToken` using `Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId`.
  - Renders the push token inside a selectable input container so it can be copied without logging to console.
  - Listens for incoming foreground notifications (`addNotificationReceivedListener`) and notification tap responses (`addNotificationResponseReceivedListener` and cold-start `getLastNotificationResponseAsync`).
  - Added route navigation button on `app/src/app/index.tsx`.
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
  - Prints ticket ID and masked token.
  - Waits 30 seconds and checks push receipts at `https://exp.host/--/api/v2/push/getReceipts`, proving the ticket-and-receipt inspection flow from decision record 0003.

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
| **Expo push with FCM credentials on development build** | AGENTS.md section 19 | Confirm Expo push works with FCM credentials on development build | **NOT VERIFIED** | Code, configuration, and spike test screen complete. Awaiting Angel's physical EAS build and device testing. |
| **Android push credentials set up for EAS build** | PRD section 13 (line 883) | Set up FCM credentials for EAS build and prove a real push reaches phone | **NOT VERIFIED** | `app/eas.json` and `app/app.json` configured. Awaiting Firebase credentials upload to EAS. |
| **End-to-end push delivery to physical phone** | PRD section 13 (line 1203) | Android push needs Firebase credentials in the EAS build and works end to end | **NOT VERIFIED** | Server script `spike:s2:send` ready to dispatch to Angel's device token. Physical delivery pending. |
| **Push ticket and receipt inspection** | Decision record 0003 & Skill Step 0 | Server retrieves ticket ID and polls push receipt from Expo service | **PARTIAL: parsing unit-tested only; no real ticket or receipt exchanged yet** | 17 unit tests in `server/test/expo-push.test.ts` verify ticket ID extraction, receipt error parsing, token parsing with brackets, and dry-run flag. Live ticket and receipt exchange with Expo Push API pending real run. |

## What was NOT Verified
1. **Physical Device Receipt**: Delivery of push notification to Angel's physical Android phone has not yet run because the EAS development build has not yet been triggered and installed.
2. **FCM V1 Delivery by Google Rails**: Live handoff from Expo push servers to Google FCM v1 has not yet been executed against real credentials.

## Consequences for the PRD (proposed, not applied)
1. **Access Token Requirement**: Expo Push API accepts unauthenticated requests by default; `EXPO_ACCESS_TOKEN` is only required if enhanced push security is toggled on in the Expo project settings.
2. **Receipt Polling Latency**: Official Expo documentation notes that while receipts are often available within seconds, Expo recommends checking up to 15 minutes after dispatch. The background maintenance job for receipt inspection should be scheduled accordingly.
