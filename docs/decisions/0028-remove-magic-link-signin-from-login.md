# 0028: Remove Magic Link Sign-In from Login UI and Unify Header Back Control
Status: accepted
Date: 2026-11-21

## Problem
Following physical device testing of Phase 10b-4, three areas of visual clutter and navigation inconsistency remained on the authentication screens:
1. **Login screen complexity**: The login screen offered both email/password login and an in-place "Email me a link instead" toggle. This added unnecessary form state, duplicate error branches, and user ambiguity on an app where primary authentication is email and password.
2. **Redundant "Rota" top bar on login**: The login screen rendered `<TopAppBar title="Rota" />`. Because login is the root of the authentication flow, it has no back navigation. The top bar created an empty, non-functional row that pushed the "Welcome back" heading down.
3. **Inconsistent back arrow styles and duplicate titles**: `/reset` and `/magic` relied on the native Expo Router stack header (`headerShown: true`), which rendered the default Android system back arrow (not our design system's Lucide icon set) and repeated screen titles ("← Password Reset", "← Magic Link") directly above the bold in-screen headings ("Choose a new password", etc.).

## Options considered
1. **Retain in-place magic link toggle on login and keep native stack headers**: (Rejected: retains unnecessary cognitive overhead on sign-in and preserves mismatched header styling and icons across auth screens).
2. **Remove magic-link server endpoints immediately**: (Rejected: premature; email verification links from sign-up and `/verify-email-needed` rely on `POST /api/v1/auth/magic-link` and the `/magic` redemption screen).
3. **Remove magic-link toggle from login UI only, remove login TopAppBar, eliminate native stack headers, and unify in-screen Lucide back controls**:
   - Remove the in-place magic link toggle, copy, and state from `login.tsx`. Login becomes strictly email and password.
   - Retain the server route `POST /api/v1/auth/magic-link`, `POST /api/v1/auth/magic-link/verify`, and the `/magic` redemption screen for email verification. Deleting the server route is deferred as a later decision.
   - Retain the tokenless `/l/magic` to `rota://login` fallback behavior (Decision 0022).
   - Remove dead `context === 'magic'` branch from `check-email.tsx`.
   - Remove `TopAppBar` from `login.tsx` completely, ensuring safe-area top padding is applied to maintain a tidy layout with no empty gap.
   - Set `headerShown: false` globally across all screens in `_layout.tsx`.
   - Add in-screen `TopAppBar` (arrow only, no title) on `/reset` and `/magic` using the unified Lucide `ArrowLeft` icon via `iconMap`.
   - Ensure the back arrow calls `router.back()` when navigation history exists, and falls back to `router.replace('/login')` on cold starts.

## Choice
Option 3: Remove magic link sign-in from login UI, drop the login top app bar, remove native stack headers, and unify single Lucide back controls across all screens.

## Details

### 1. Login Screen Simplification
- The login screen UI now supports only email and password authentication.
- Removed state `isMagicMode`, handler `handleMagicLink`, and toggle button `<Button testID="login-toggle-mode-button">`.
- Removed `<TopAppBar title="Rota" />`. Safe-area top padding (`Math.max(insets.top, 16) + 16`) is applied directly to the container so "Welcome back" sits cleanly below the status bar.
- Form validation requires both valid email and password (1–128 characters) before enabling the submit button.

### 2. Magic Link & Verification Backend Preservation
- The server route `POST /api/v1/auth/magic-link` remains active. It is used when unverified users request a verification link from `/verify-email-needed` and when resending links from `/check-email`.
- The `/magic` screen remains active to redeem both `MAGIC` (15m) and `VERIFY_EMAIL` (24h) tokens.
- Tokenless deep links (`/l/magic` without token) continue to route safely to `rota://login` per Decision 0022.
- Deleting or deprecating the backend magic-link login route is deferred to a future milestone.
- Removed unreachable `context === 'magic'` description branch from `check-email.tsx`.

### 3. Unified Single-Header & Lucide Back Control
- In `_layout.tsx`, all screens specify `headerShown: false`, eliminating native system headers.
- Screens requiring back navigation (`/signup`, `/check-email`, `/verify-email-needed`, `/reset`, `/magic`) render an in-screen `<TopAppBar onNav=... />` with no title.
- The back control uses the Lucide `ArrowLeft` icon via `iconMap['arrow_back']`.
- Tapping the back arrow checks `router.canGoBack()`: if true, it calls `router.back()`; if false (e.g. cold start from an emailed deep link), it falls back to `router.replace('/login')`.
- Flow root screens (`/login`, `/home`) have no back control.

## Consequences
- `app/src/app/login.tsx`: Removed magic-link toggle, removed `TopAppBar`, added safe-area top padding.
- `app/src/app/check-email.tsx`: Removed dead `context === 'magic'` branch.
- `app/src/app/_layout.tsx`: Explicitly disabled native headers across all stack screens.
- `app/src/app/reset.tsx` & `app/src/app/magic.tsx`: Added title-less in-screen `TopAppBar` with cold-start fallback.
- `app/src/app/signup.tsx`: Upgraded back handler to safely fall back to `/login` when history is absent.
- `app/test/authScreens.test.tsx`: Removed login magic toggle tests; added tests for login without toggle/title, and verified back arrow behavior with and without navigation history.
