# Phase 10: Mobile Authentication & Foundation Plan of Record

| | |
|---|---|
| Status | Approved Plan of Record |
| Date | 2026-11-01 |
| Scope | Mobile App (`/app`) Authentication, Theme, Components, and Session Lifecycle |
| Precedence | `docs/PRD.md` and `docs/API-CONTRACT.md` are the source of truth. |

---

## Plain-Language Summary

Authentication on mobile connects your phone securely to the backend without making you re-type passwords all the time. When you sign up or log in, the server returns a 15-minute access token and a 30-day refresh token. The app saves these into the phone's encrypted hardware vault (`expo-secure-store`), never in regular storage. A central API client automatically includes your access token on every request, and silently uses the refresh token to get a new one before the old one expires. If an email link is clicked—whether for a magic sign-in or a password reset—Android opens the app directly via custom scheme deep links (`rota://`), taking you straight to the right screen. If a token is ever stolen, reused, or expired, or when a user logs out, the app immediately purges all tokens from secure storage, resets the auth store, and clears the TanStack Query cache (including any persisted cache).

---

## 1. Screens & Navigation

Every screen required for Milestone 1 authentication:

### 1.1 Welcome Screen (`/welcome`)
- **Route Name**: `/welcome` (or unauthenticated index)
- **Purpose**: Brand introduction and primary entry point offering options to sign up or log in.
- **API Call**: None.
- **States**:
  - *Loading*: Static presentation, no loading state.
  - *Error*: None.
  - *Success*: Tapping "Create an account" navigates to `/signup`; tapping "Log in" navigates to `/login`.
- **API Contract Error Codes**: None.

### 1.2 Sign-Up Screen (`/signup`)
- **Route Name**: `/signup`
- **Purpose**: Account creation with email and password adhering to the minimum 10-character policy.
- **API Call**: `POST /api/v1/auth/signup` with body `{ email, password }`.
- **Password Checklist**: Interactive checklist item directly beneath the password field: `[✓] At least 10 characters` that dynamically turns green once 10 characters are entered (Decision: Option A; PRD FR-AUTH-01).
- **States**:
  - *Loading*: Submit button disabled with loading indicator ("Creating account…").
  - *Error*: Inline field validation or top banner.
  - *Success*: Navigates to Check-Your-Email screen (`/check-email?email=...&context=signup`).
- **API Contract Error Codes**:
  - `400 VALIDATION_ERROR`: Malformed email, password < 10 or > 128 characters, or unrecognized fields.
  - `413 VALIDATION_ERROR`: Request body exceeds 100kb.
  - `429 RATE_LIMITED`: Exceeded 20 requests/hour per IP or 5 requests/hour per email; displays `Retry-After` delay.
  - `503 INTERNAL`: Redis offline (fail-closed); shows service temporarily unavailable with retry option.
  - `500 INTERNAL`: Unhandled server exception.

### 1.3 Sign-In Screen (`/login`)
- **Route Name**: `/login` (replaces temporary diagnostic screen)
- **Purpose**: Authenticate existing users via email and password; provides links to "Email me a link" action, forgot password, and sign-up.
- **Actions**: "Email me a link" is an in-place action/mode on `/login` (not a separate route), which dispatches `POST /api/v1/auth/magic-link` with `{ email }` and navigates to `/check-email?email=...&context=magic`.
- **API Call**: `POST /api/v1/auth/login` with body `{ email, password, deviceId? }`.
- **States**:
  - *Loading*: Submit button disabled with loading indicator ("Logging in…").
  - *Error*: Inline alert displaying "Email or password is incorrect" (never reveals whether the email exists).
  - *Success*: Persists `accessToken`, `refreshToken`, and `user` object in `expo-secure-store`; transitions to authenticated Home screen (`/home`).
- **API Contract Error Codes**:
  - `401 UNAUTHENTICATED`: Invalid credentials ("Email or password is incorrect").
  - `403 EMAIL_NOT_VERIFIED`: Correct password on unverified email; navigates directly to `/verify-email-needed`.
  - `400 VALIDATION_ERROR`: Malformed inputs or unexpected fields.
  - `413 VALIDATION_ERROR`: Request body exceeds 100kb.
  - `429 RATE_LIMITED`: Exceeded 10 requests/15min per IP or 5 requests/15min per email; shows retry delay.
  - `503 INTERNAL`: Redis offline (fail-closed); service temporarily unavailable with retry.
  - `500 INTERNAL`: Unhandled server exception.

### 1.4 Check-Your-Email Screen (`/check-email`)
- **Route Name**: `/check-email`
- **Purpose**: Confirm link dispatch after sign-up, magic link request, or password reset request. Offers "Open email app", "Resend link", and "Use different email".
- **Resend Rule**: Resend never calls `signup`, because the mobile app does not keep passwords in memory or storage. Resend uses:
  - For `signup` and `verify` contexts: `POST /api/v1/auth/magic-link` with `{ email }`.
  - For `reset` context: `POST /api/v1/auth/password-reset/request` with `{ email }`.
- **States**:
  - *Loading*: "Resend link" button disabled with spinner.
  - *Error*: Banner alert if resend fails (e.g. rate limit).
  - *Success*: Toast confirming "New link sent to {email}".
- **API Contract Error Codes**: `400 VALIDATION_ERROR`, `413 VALIDATION_ERROR`, `429 RATE_LIMITED`, `503 INTERNAL`, `500 INTERNAL`.

### 1.5 Verify-Email-Needed Screen (`/verify-email-needed`)
- **Route Name**: `/verify-email-needed`
- **Purpose**: Shown when sign-in returns `403 EMAIL_NOT_VERIFIED`.
- **Design**: Composed using `AuthLayout` with an informative warning `Alert`: *"Please verify your email before logging in"*, displaying the prefilled email, an "Email me a sign-in link" button, and a "Back to log in" button (Decision: Option A).
- **API Call**: `POST /api/v1/auth/magic-link` with body `{ email }`.
- **States**:
  - *Loading*: Button disabled with loading indicator.
  - *Error*: Banner alert if rate-limited or unavailable.
  - *Success*: Navigates to `/check-email?email=...&context=magic`.
- **API Contract Error Codes**: `400 VALIDATION_ERROR`, `413 VALIDATION_ERROR`, `429 RATE_LIMITED`, `503 INTERNAL`, `500 INTERNAL`.

### 1.6 Magic Link / Verification Deep-Link Screen (`/magic`)
- **Route Name**: `/magic` (replaces temporary diagnostic screen)
- **Purpose**: Custom scheme deep-link target (`rota://magic?token=...`). Consumes one-time `MAGIC` (15m) or `VERIFY_EMAIL` (24h) token, marks email verified, establishes session, and logs the user in.
- **Signed-In Guard**: If opened while already signed in, the link is **not** redeemed. The app navigates to `/home` and leaves the token unused. It never switches accounts silently.
- **Tokenless Fallback**: Tokenless `rota://login` (via `/l/magic` per Decision 0022) navigates directly to `/login`.
- **API Call**: `POST /api/v1/auth/magic-link/verify` with body `{ token, deviceId? }`.
- **States**:
  - *Loading*: Full-screen `CircularProgress` with "Signing you in…".
  - *Error*: `EmptyState` with `icon="link_off"` and title "This link is no longer valid", plus action buttons "Send a new link" and "Back to log in".
  - *Success*: Saves tokens and user object in `expo-secure-store`; navigates to `/home`.
- **API Contract Error Codes**:
  - `410 TOKEN_USED`: Expired, unknown, or previously consumed token ("This link is no longer valid").
  - `400 VALIDATION_ERROR`: Missing or malformed token string.
  - `413 VALIDATION_ERROR`: Payload exceeds 100kb.
  - `429 RATE_LIMITED`: Global IP rate limit exceeded (300 req/min).
  - `500 INTERNAL`: Unhandled server exception.

### 1.7 Password Reset Request Screen (`/forgot-password`)
- **Route Name**: `/forgot-password`
- **Purpose**: Request an emailed password reset link.
- **API Call**: `POST /api/v1/auth/password-reset/request` with body `{ email }`.
- **States**:
  - *Loading*: Button disabled with loading indicator.
  - *Error*: Banner alert if rate-limited or server unavailable.
  - *Success*: Navigates to `/check-email?email=...&context=reset`.
- **API Contract Error Codes**: `400 VALIDATION_ERROR`, `413 VALIDATION_ERROR`, `429 RATE_LIMITED`, `503 INTERNAL`, `500 INTERNAL`.

### 1.8 Password Reset Confirm Deep-Link Screen (`/reset`)
- **Route Name**: `/reset` (replaces temporary diagnostic screen)
- **Purpose**: Custom scheme deep-link target (`rota://reset?token=...`). Allows the user to enter and confirm a new password.
- **API Call**: `POST /api/v1/auth/password-reset/confirm` with body `{ token, password }` (per `docs/API-CONTRACT.md` Section 5.9; note field name is `password`, not `newPassword`).
- **States**:
  - *Loading*: "Save password" button disabled with spinner.
  - *Error*: Displays "This link is no longer valid" on token invalidity (`410 TOKEN_USED`), or shows field error if passwords do not match or are < 10 characters.
  - *Success*: User is **not** logged in (sessions revoked); wipes any local tokens, clears query caches, and navigates to `/login` with success banner: "Password updated. Log in with your new password."
- **API Contract Error Codes**:
  - `410 TOKEN_USED`: Expired or reused reset token ("This link is no longer valid").
  - `400 VALIDATION_ERROR`: Password < 10 or > 128 characters, or missing/invalid token.
  - `413 VALIDATION_ERROR`: Payload exceeds 100kb.
  - `429 RATE_LIMITED`: Rate limit exceeded.
  - `500 INTERNAL`: Unhandled server exception.

### 1.9 Signed-In Placeholder Screen with Logout (`/home`)
- **Route Name**: `/home`
- **Purpose**: Milestone 1 authenticated home placeholder confirming session validity (Decision: Option A). Displays authenticated User ID nanoid, email address, active session status badge, and provides "Log out" (current device) and "Log out of all devices" actions.
- **API Calls**:
  - `POST /api/v1/auth/logout` with body `{}` and header `Authorization: Bearer <accessToken>`.
  - `POST /api/v1/auth/logout-all` with body `{}` and header `Authorization: Bearer <accessToken>`.
- **States**:
  - *Loading*: Button disabled with loading spinner while logout is in flight.
  - *Error*: If server returns an error, the app still clears local secure storage and TanStack query cache, and redirects to `/welcome`.
  - *Success*: Tokens deleted, query caches purged, memory state cleared, navigates to `/welcome`.
- **API Contract Error Codes**:
  - `401 UNAUTHENTICATED`: Token expired or revoked; purges local tokens and redirects to sign-in.
  - `429 RATE_LIMITED`: Rate limited.
  - `500 INTERNAL`: Server error.

---

## 2. Design System Alignment & User Decisions

### 2.1 Design Tokens Ported
- Colors: `tokens/colors.css` (full light and dark palettes, brand cyan `#0EACCC`, AX-01 and AX-02 exceptions preserved).
- Typography: 15 roles, Plus Jakarta Sans bundled `.ttf` files.
- Spacing, Shape, Elevation, Motion from design system tokens.

### 2.2 User Decisions Recorded
1. **Password Checklist**: **Option A** — An active checklist item directly beneath the password field: `[✓] At least 10 characters` that dynamically turns green once 10 characters are entered (PRD FR-AUTH-01).
2. **Verify-Email-Needed Screen**: **Option A** — Compose using `AuthLayout` with an informative warning `Alert`: *"Please verify your email before logging in"*, displaying the prefilled email, an "Email me a sign-in link" button, and "Back to log in" button.
3. **Signed-In Milestone 1 Placeholder**: **Option A** — Dedicated `/home` screen displaying User ID nanoid, email address, session status badge, and "Log out" / "Log out of all devices" buttons.
4. **Tokenless Magic Link Mapping**: **Option A** — Map `rota://login` directly to `/login` (per Decision 0022).
5. **Decision A (Passwords)**: Passwords follow all six rules on sign-up and reset across the app and server (length 10–128 characters, one uppercase letter, one lowercase letter, one number, one symbol, and no whitespace anywhere, per Decisions 0027 and 0029). Passwords containing whitespace trigger an inline error ("Passwords can't contain spaces.") on sign-up and reset; whitespace is never silently trimmed. Login continues to accept any password from 1 to 128 characters with no composition rules and no trimming (per API contract §4.2, §5.1, §5.2, §5.9). Check the length explicitly and show an inline error if exceeded; no silent truncation.
6. **Decision B (Check-Email Email Store)**: `/check-email` email kept in an in-memory store only (`pendingEmailStore`), never in URL query params, never in SecureStore or AsyncStorage, and never in logs. If the store is empty (e.g. app reloaded on that screen), display generic copy "We sent you a link. Open it on this device to continue.", provide a "Back to sign in" button, and hide the Resend button.
7. **Decision C (Open Email App)**: Open email app removed because `mailto:` opens a blank compose screen rather than the inbox (Decision 0026).
8. **Decision D (Token Rules & Pre-flight Check)**: Token rules (pattern `^[A-Za-z0-9_-]{1,128}$`, reject array params, removed from the route immediately via `router.replace(...)` to prevent token leakage into navigation history, analytics, or logs, memory only, never logged). On `/reset`, a pre-flight token check route (`POST /api/v1/auth/password-reset/check`, Decision 0026) verifies token freshness before rendering the form, immediately showing `InvalidLink` if already consumed or expired. On `/magic`, missing or invalid tokens redirect to `/login` (Decision 0022).
9. **Decision E (Reset Link Without Token)**: A reset link without a token opens the request form (`/reset` request mode) allowing the user to enter their email and request a reset link.
10. **Decision F (Shared InvalidLink Component)**: Shared `InvalidLink` component for 410 `TOKEN_USED` responses and malformed links on `/magic` and `/reset`, following Material Design 3 error `EmptyState` and 56dp form-height primary action button. A malformed token on `/reset` shows the invalid-link state with a "Request a new reset link" button.
11. **Decision G (Login Screen Magic-Link Removal & Unified Headers)**: Magic-link sign-in toggle removed from the login screen UI (Decision 0028). Login is strictly email and password. Server routes and `/magic` screen remain active for email verification. The "Rota" TopAppBar is removed from login; native stack headers (`headerShown: false`) are disabled across all screens, and in-screen `TopAppBar`s use the single Lucide `ArrowLeft` icon with cold-start fallback to `/login`. Heading vertical alignment on `/login` uses `TOP_APP_BAR_HEIGHT` (64dp) + safe-area top inset + 16dp container padding to match the heading y-position of `/signup` and `/reset` without rendering a top bar.

---

## 3. Sub-Phase Structure

```mermaid
flowchart TD
    A["Sub-Phase 10a-1:<br/>Theme & Base Components"] --> B["Sub-Phase 10a-2:<br/>Auth Storage, QueryClient & API Client"]
    B --> C["Sub-Phase 10b:<br/>Primary Auth Screens"]
    C --> D["Sub-Phase 10c:<br/>Deep Links & Token Redemption"]
    D -.-> E["Phase 11:<br/>Full Test Matrix & Milestone 1 Evidence"]
```

### Sub-Phase 10a-1: Theme & Base Components (Current)
- Port design system tokens to React Native: `app/src/theme/tokens.ts`, `colors.ts`, `typography.ts`, `spacing.ts`, `shape.ts`, `elevation.ts`, `theme.ts`, `useTheme.ts`.
- Port base components:
  - `app/src/components/core/Icon.tsx` (Material Symbols Outlined, glyph-to-codepoint map, bundled `.ttf`).
  - `app/src/components/actions/Button.tsx` (filled, tonal, elevated, outlined, text; AX-01 preserved).
  - `app/src/components/inputs/TextField.tsx` (outlined, filled, password show/hide toggle; AX-02 preserved).
  - `app/src/components/navigation/TopAppBar.tsx` (small, nav icon, actions).
  - `app/src/components/feedback/Alert.tsx` (success, warning, error, info tones).
  - `app/src/components/feedback/EmptyState.tsx` (neutral, primary, error tones with icon, title, copy, actions).
  - `app/src/components/feedback/CircularProgress.tsx` (indeterminate and determinate spinner).
- Bundle fonts: Plus Jakarta Sans (Regular 400, SemiBold 600) and Material Symbols Outlined `.ttf` files in `app/assets/fonts/`. No network fonts.
- Component showcase route behind `isSpikesEnabled()` (accessible for testing, removed before production build).
- Tests: Theme token verification test and component render tests.
- *Strict constraint*: Do not install `expo-secure-store` or `zustand` in 10a-1.

### Sub-Phase 10a-2: Auth Storage, QueryClient & API Client
- Install pre-approved libraries: `expo-secure-store` and `zustand`.
- Setup central `QueryClient` (`app/src/lib/queryClient.ts`) with clear helper (`clearQueryClient()`).
- Build `app/src/lib/secureStore.ts`: token and user storage in encrypted vault; no `AsyncStorage` for tokens.
- Build `app/src/lib/apiClient.ts`:
  - Request envelope `{ data }` / `{ error: { code, message } }`.
  - `X-Request-Id` reflection and propagation.
  - Single-flight refresh mutex with queuing.
  - Refresh exclusion on auth routes (login, refresh, magic verify).
  - Complete cache clearance (`clearQueryClient()` + `secureStore.clear()`) on `TOKEN_REUSED`, refresh failure, or logout.
- Build `app/src/lib/authStore.ts` (Zustand auth session state).
- Tests: `secureStore.test.ts`, `apiClient.test.ts`, `authStore.test.ts`.

### Sub-Phase 10b-1: Primary Auth Screens
- Implemented screens:
  - `app/src/app/signup.tsx` (with password checklist Option A)
  - `app/src/app/login.tsx` (supports password login and in-place "Email me a link" mode)
  - `app/src/app/check-email.tsx` (resend calls `magic-link` or `password-reset/request`, never `signup`)
  - `app/src/app/verify-email-needed.tsx` (Option A layout)
  - `app/src/app/home.tsx` (Option A signed-in placeholder with logout and logout-all)
- Navigation stack update in `app/src/app/_layout.tsx` and auth gate in `app/src/app/index.tsx`.
- Tests: Unit and interaction tests in `app/test/authScreens.test.tsx`.

### Sub-Phase 10b-2: The Real /magic and /reset Screens
- Real redemption and reset screens replacing diagnostic placeholders:
  - `app/src/app/magic.tsx`: Redeems single-use token via `POST /api/v1/auth/magic-link/verify`. Immediately strips token from route param. On user switch, purges `queryClient`. On 410, renders shared `InvalidLink`.
  - `app/src/app/reset.tsx`: Two modes:
    1. Request reset form (no token): opens the request form (Decision E), calls `POST /api/v1/auth/password-reset/request`, sets in-memory pending email (Decision B), navigates to `/check-email?context=reset`.
    2. Confirm new password form (with token): pre-flight checks token freshness via `POST /api/v1/auth/password-reset/check` (Decision 0026), immediately rendering `InvalidLink` on 410 before form display. Validates 10–128 character policy with no silent truncation (Decision A), strips token from route immediately (Decision D), calls `POST /api/v1/auth/password-reset/confirm` with `{ token, password }`, wipes local session/cache on success without network logout, and navigates to `/login` with success banner. On 410 or a malformed token, renders shared `InvalidLink` (Decision F).
- Shared `InvalidLink` component (`app/src/components/auth/InvalidLink.tsx`): Material Design 3 error `EmptyState` with 56dp action button (Decision F).
- In-memory store (`app/src/lib/pendingEmailStore.ts`): Holds email for cross-screen transitions without URL exposure or persistent storage (Decision B).
- Password length enforcement: 10 to 128 characters on sign-up/reset, 1 to 128 on login; inline error with no silent truncation (Decision A).
- "Forgot password?" link on `/login` navigating to `/reset`.
- Tests: Comprehensive unit tests in `app/test/authScreens.test.tsx`.

### Sub-Phase 10b-6: Splash Screen and 3-Screen Onboarding Carousel
- Branded JS `Splash` component with placeholder `BrandMark` (`app/src/components/brand/`):
  - Rounded square in `theme.colors.primary` with bold white "R" in Plus Jakarta Sans (`PlusJakartaSans-Bold`, 700 weight).
  - Centered on app background; integrates server wake notice (`useServerWakeNotice`) if session restore takes > 5s.
  - Held for at least 600ms on cold launch to eliminate flicker during bootstrap and storage flag resolution.
  - Native splash (`app.json`) is kept unchanged and hides once bundled fonts load (`fontsLoaded || fontError`).
- 3-screen horizontally paged carousel (`app/src/app/onboarding.tsx`) - Designer Version:
  - Distinct soft container tints per page (pale cyan, pale lavender, pale mint) with matching deeper stage tints and SVG pattern dots (`react-native-svg` `<Pattern>`).
  - Top navigation row: animated 3-segment progress indicator (`SegmentedProgress.tsx`, respects system reduce-motion) + 48dp Skip button on pages 1 & 2 ONLY (Page 3 has no Skip button).
  - Exactly two lines of title using fixed 34dp bold `onboardingTitle` token (40dp lineHeight; mathematically proven to fit "Everyone knows" on 360dp width).
  - Illustration stage fills remaining vertical space (`flex: 1`), uniformly scaling a 328 x 400 reference artboard using pure `fitScale` utility.
  - Swappable vector illustrations (`ScheduleIllustration.tsx`, `NotifyIllustration.tsx`, `SwapIllustration.tsx`, `ShiftRowMock.tsx`, `AvatarSlot.tsx`) built only from Views, design tokens, Lucide icons, and `react-native-svg`; decorative elements and mock text hidden from accessibility tree.
  - Pinned bottom CTA buttons directly on page tint: "Next" on pages 1 & 2 (48dp height); "Create an account" (goes to `/signup`) and text button "Already have an account? Log in" (goes to `/login`) on page 3.
  - Android hardware back button: navigates to previous page on pages 2 & 3; leaves the app on page 1.
- Cold start gate in `app/src/app/index.tsx`:
  - Signed in -> `/home`.
  - Not signed in and onboarding unseen -> `/onboarding`.
  - Not signed in and onboarding seen -> `/login`.
  - Stored flag `rota.onboarding.v1.seen` in `expo-secure-store`; fails safe (unseen) on error.
  - Deep links bypass index.tsx and are permitted by isPublicRoute in _layout.tsx, skipping onboarding directly to destination routes.
  - Dev-only "Replay onboarding" button on showcase screen (`/showcase`).
- Tests: `app/test/onboarding.test.tsx` (21 tests), `app/test/fitScale.test.ts` (7 tests), and updated `app/test/authScreens.test.tsx` (75 tests). Decision 0030.

### Sub-Phase 10c: Deep Link Behavior & Token Redemption
- Pure client token validation (`app/src/lib/deepLinkParams.ts`):
  - Validates `token` query parameter against server base64url regex (`^[A-Za-z0-9_-]{1,128}$`).
  - Distinguishes between `missing`, `empty`, `invalid`, and `valid` tokens without network I/O.
- Dedicated unknown route handler (`app/src/app/+not-found.tsx`):
  - Uses `<Redirect href="/" />` to route unrecognized deep links (e.g. `rota://unknown`) cleanly to the root auth/onboarding gate without crashing or redirect loops.
- Robust token redemption and route handling (`app/src/app/magic.tsx`, `app/src/app/reset.tsx`, `app/src/app/login.tsx`):
  - **Cold-start bootstrap guard**: Waits for session bootstrap (`status !== 'loading'`) before evaluating links or navigation on `/magic` and `/reset`.
  - **Signed-in magic link protection (Scenario C)**: If a signed-in user opens a magic link, the link is **not** redeemed (preventing burning another user's single-use token). Displays informational notice ("You're already signed in", "Sign out first if this link is for a different account.") with a "Go to home" button.
  - **Scenario G token validation**:
    - `/magic`: Missing, empty, or malformed tokens immediately display `InvalidLink` ("This link is no longer valid", button "Back to sign in") with NO server call.
    - `/reset`: Missing token displays the Request Reset form ("Forgot password?"). Empty or malformed tokens immediately display `InvalidLink` with NO server call.
  - **Token sanitization**: Immediately strips token parameter from route state (`router.setParams({ token: undefined })`) so tokens never linger in URL history or navigation stacks.
  - **Navigation fallbacks**: Android hardware back button and top app bar back control inspect `router.canGoBack()`. If `false`, falls back to `/home` if signed in, or `/login` if signed out.
  - **Login screen navigation (Scenario K)**: `/login` redirects to `/home` only when `status === 'signedIn'` (never while `loading`), ensuring both deep links and form logins navigate to `/home` exactly once.
  - **Showcase test harness**: Eight live deep link triggers added to `/showcase` behind `isSpikesEnabled()` for physical device verification.
- Tests: `app/test/deepLinkParams.test.ts` (15 tests) and updated `app/test/authScreens.test.tsx` (81 tests). Decision 0031.

---

## 4. Security & Architecture Checklist

| Rule | Implementation Mechanism | Verification |
|---|---|---|
| **Tokens strictly in `expo-secure-store`** | `secureStore.ts` uses `SecureStore.setItemAsync` for `accessToken`, `refreshToken`, and user object. | Grep across `/app` asserts 0 occurrences of `AsyncStorage` referencing tokens (Rule N-10, PRD FR-AUTH-02). |
| **Purge on `TOKEN_REUSED` & Logout** | On `TOKEN_REUSED`, refresh failure, logout, or logout-all: `secureStore.clear()`, `authStore.reset()`, and `queryClient.clear()` + persisted query cache purge. | Unit tests in `apiClient.test.ts` and `homeLogout.test.tsx`. |
| **No refresh after 401 on auth routes** | `apiClient.ts` blocks refresh when a 401 originates from `/auth/login`, `/auth/refresh`, or `/auth/magic-link/verify`. | Unit test asserts refresh handler is never invoked for auth endpoints. |
| **Single-flight refresh mutex** | A shared `refreshPromise` serializes refresh requests. Concurrent 401s queue behind the same in-flight refresh. | Concurrency unit test asserts exactly one `POST /auth/refresh` is dispatched. |
| **No token leaks in logs** | Sensitive headers (`Authorization`), token query params, and body passwords are scrubbed before logging. | Logger unit test verifies redaction. |
| **Approved dependencies only** | Only pre-approved packages from AGENTS.md §5.1 are installed. No unapproved packages (e.g. Sentry RN, `@expo-google-fonts/*`). | Verified in `package.json` review. |
