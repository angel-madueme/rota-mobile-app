# 0031: Deep Link Behavior and Token Redemption

Status: accepted  
Date: 2026-11-23  

## Problem
Rota supports three custom URL scheme deep links on Android (`rota://magic?token=...`, `rota://reset?token=...`, and `rota://login`), launched directly or via the server landing pages `/l/magic` and `/l/reset`.

Prior to this decision:
1. **Missing or malformed tokens**: Missing or invalid tokens on `/magic` silently bounced the user to `/login` (Decision 0022), leaving users confused about why their email link did not work.
2. **Cold start races**: If the app cold-started from an email link, screens could execute before the authentication store bootstrap settled, risking premature redirects or state inconsistencies.
3. **Magic links opened while signed in**: Redeeming a magic link while already logged in could burn a one-time token meant for a different account, or trigger unintended session overwrites without explicit user intent.
4. **Login screen while signed in**: Navigating to `rota://login` while already authenticated left the user on the credentials screen or risked duplicate navigation events.
5. **Unknown routes**: Tapping an unrecognized deep link scheme (e.g. `rota://unknown`) had no dedicated handler, risking crashes or unhandled routing loops.
6. **Token privacy**: Tokens present in URL params could linger in route state, history, or debug output if not immediately sanitized and stripped.

## Options Considered

1. **Silent Redirects for All Invalid Links**:
   - Keep Decision 0022 behavior: silently redirect missing or malformed tokens to `/login`.
   - *Rejected*: Confusing UX. Users who tap an expired or damaged link should see clear feedback explaining that the link is no longer valid, with an actionable next step, rather than wondering why they landed on a generic login screen.

2. **Automatic Account Switching on Signed-in Magic Link**:
   - If User A is signed in and User B's magic link is opened, redeem the link, overwrite User A's session, and log in as User B.
   - *Rejected*: Dangerous. Burning a single-use verification or login token without the active user's conscious confirmation could strand another user. Multi-account switching is out of scope.

3. **Explicit State Handling with Pure Validation, Dedicated Not-Found Route, and Safe Non-Redemption**:
   - Validate token format purely on the client before calling the server using the server's exact base64url regex (`^[A-Za-z0-9_-]{1,128}$`).
   - If signed in and a magic link is opened, do not redeem it; inform the user and leave the token untouched.
   - Route unknown paths to the root auth gate via `+not-found.tsx`.
   - Strip token from route params immediately after capture.

## Choice
Option 3: Pure client validation, explicit invalid states, non-redemption of magic links while signed in, cold start bootstrap guards, and route parameter sanitization.

---

## Details

### 1. Scenario Matrix (Scenarios A through K)

| Scenario | Trigger / Condition | Expected Behavior |
|---|---|---|
| **A** | Cold start, signed out, open `rota://login` | App bootstraps auth state (`status === 'loading'`). When bootstrap confirms signed-out, renders the login form. |
| **B** | Cold start, signed out, open `rota://reset?token=...` | Waits for bootstrap. Strips token into memory. Runs pre-flight check (`POST /auth/password-reset/check`). If valid (200), shows confirm password form. If missing (`rota://reset`), shows request reset form. If empty (`rota://reset?token=`) or malformed, shows `InvalidLink` without network call. |
| **C** | Signed-in user opens `rota://magic?token=...` | Does NOT redeem the token. Displays notice using `InvalidLink` layout: Title: "You're already signed in", Body: "Sign out first if this link is for a different account.", Button: "Go to home" (`router.replace('/home')`). The token stays untouched. |
| **D** | Cold start, signed out, open `rota://magic?token=...` | Displays loading spinner while bootstrap settles (`status === 'loading'`). Once `signedOut`, strips token from params and calls `POST /auth/magic-link/verify` once. On success, stores session and redirects to `/home`. |
| **E** | Warm start (app running or backgrounded), deep link opened | Screen receives new params. If new token arrives, initiates fresh attempt. If identical token is already in progress, ignores duplicate. Token is stripped from params immediately. |
| **F** | Onboarding visible (first launch), open deep link | Deep links mount their destination route directly (bypassing the `index.tsx` auth gate). The root layout (`_layout.tsx`) classifies `/magic`, `/reset`, and `/login` as public routes in `isPublicRoute`, allowing them to mount and execute regardless of onboarding status so verification or reset is never blocked. |
| **G** | Bad, empty, or missing tokens | **`/magic`**: Missing, empty (`?token=`), or malformed tokens show `InvalidLink` ("This link is no longer valid", button "Back to sign in") with NO server call.<br>**`/reset`**: Missing token shows Request Reset form ("Forgot password?"). Empty (`?token=`) or malformed tokens show `InvalidLink` with NO server call. |
| **H** | Unknown path (e.g. `rota://unknown`) | Caught by `app/src/app/+not-found.tsx`, which executes `<Redirect href="/" />` to route cleanly to the root auth gate without crashes or loops. |
| **I** | Duplicate quick taps (tapping link twice rapidly) | In-memory attempt store tracks `attempt.token` and `phase !== 'idle'`. Subsequent immediate calls see token in progress and do not issue duplicate requests. |
| **J** | Offline when opening deep link | Server call fails with network error. Screen shows Connection Failed alert with "Retry" action. Pressing "Retry" retries redemption using captured token. |
| **K** | Signed-in user opens `rota://login` | `login.tsx` detects `status === 'signedIn'` (never while `loading`) and calls `router.replace('/home')` exactly once. Normal form login also navigates exactly once without duplicate calls. |

### 2. Resolution for Scenario G
The initial prompt suggested treating all bad, empty, or missing tokens identically across all routes. This was refined:
- `/magic` has no standalone form without a token (magic link sign-in was removed from login under Decision 0028). Thus, missing, empty, or malformed tokens all display `InvalidLink` with action "Back to sign in".
- `/reset` serves two functions: requesting a reset link (when opened without a token, e.g. via "Forgot password?" or `rota://reset`) and confirming a new password (when opened with `?token=...`). Therefore:
  - Missing token (`rota://reset`) displays the Request Reset form.
  - Empty token (`rota://reset?token=`) or malformed token displays `InvalidLink` without making any network call.

### 3. Token Format and Validation
All tokens issued by the server are generated from 32 bytes of cryptographically secure random bytes encoded as `base64url` (43 characters). The server validates tokens with `^[A-Za-z0-9_-]{1,128}$`.
The client's pure helper `app/src/lib/deepLinkParams.ts` validates tokens against this exact pattern before initiating any network request, protecting against injection, malformed URLs, and wasted network roundtrips.

### 4. Token Privacy Rules
1. **Never logged**: Tokens are never written to `console.log`, `console.error`, Pino/Pinhole logger, or test output.
2. **Never stored in persistent storage**: Tokens are held only in short-lived component/store memory and are never written to `AsyncStorage` or `SecureStore`.
3. **Never displayed in UI**: Tokens are never rendered in text, alert bodies, error banners, or accessibility labels.
4. **Stripped from route params**: As soon as a screen captures the token param, it calls `router.setParams({ token: undefined })` to prevent the token from remaining in URL history or navigation state.

### 5. Hardware Back and Navigation Fallbacks
When a user arrives at `/magic` or `/reset` via a deep link on Android, the navigation stack may have no previous history:
- If `router.canGoBack()` is `true`: calls `router.back()`.
- If `router.canGoBack()` is `false`:
  - If user is `signedIn`: navigates to `/home`.
  - If user is `signedOut`: navigates to `/login`.
The top app bar back arrow uses identical logic to physical hardware back.

### 6. What Was Deliberately Not Built
- **No account switching**: If a signed-in user opens another user's magic link, the app does not offer or execute account switching. The active session remains intact and the token remains unconsumed.
- **No client token decoding**: Tokens are opaque random strings; the client performs no heuristic payload parsing.

### 7. Open Questions
1. **Onboarding completion upon verification/reset**: When an unverified user completes email verification via a magic link or resets their password from an external link on first launch, should the onboarding flow (`hasSeenOnboarding`) be marked as seen automatically, or should they still see onboarding on subsequent visits? (Currently, `hasSeenOnboarding` remains in its existing state).
2. **Push notification tap routing**: Future milestone deep links (e.g. `rota://shifts/:id`) will follow this established architecture pattern.

---

## Consequences
- Added `app/src/lib/deepLinkParams.ts` with comprehensive unit tests (`app/test/deepLinkParams.test.ts`).
- Added `app/src/app/+not-found.tsx` to safely redirect unknown deep link paths to `/`.
- Updated `app/src/app/magic.tsx`, `app/src/app/reset.tsx`, and `app/src/app/login.tsx` to enforce cold-start guards, token stripping, and navigation fallbacks.
- Updated `app/src/components/auth/InvalidLink.tsx` to support informational icon and tone overrides for the signed-in state.
- Added deep link test harness to the component showcase (`app/src/app/showcase.tsx`) behind `isSpikesEnabled()`.
