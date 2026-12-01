# 0040: In-App Invite Preview, Pending Invite Persistence, and Accept Flow

Status: accepted  
Date: 2026-12-01  

## Context and Problem

Phase 16a delivered the server endpoints `POST /api/v1/invites/preview`, `POST /api/v1/invites/accept`, and the `GET /l/invite` landing page (Decision `0039`). Completing `FR-TEAM-03`, `FR-AUTH-02`, `FR-AUTH-07`, and `FR-LINK-01` in the Android app requires handling `rota://invite?token=...` across cold starts, background resumes, and active sessions while covering several hazards:

1. **Email verification interrupts memory state**: A new user who taps an invite link, signs up, switches to their email app, and returns via `rota://magic?token=...` can have the OS terminate backgrounded app memory. Holding the invite only in memory would lose both the invite token and the intent to accept automatically after verification.
2. **Stale Create-Team gate trap**: Signed-in users with zero memberships are normally routed to `/create-team`. If a pending invite exists, routing to `/create-team` before accepting the invite would force them to create a separate team instead of joining the invited team.
3. **Token security and expiration**: Invite tokens are bearer credentials for joining a team and must never be stored in `AsyncStorage`, logged, displayed, sent to crash reporting, or kept indefinitely past their 7-day server lifetime.
4. **Wrong-account protection**: If a signed-in user opens an invite meant for a different email address, switching accounts must sign out of the current session without discarding the pending invite token.

## Decisions

### 1. Pending Invite Persistence (`expo-secure-store` + Zustand)
- Pending invite data is persisted in `expo-secure-store` (never `AsyncStorage`) under `rota_pending_invite` with `{ token, savedAt, preview, autoAccept }` and mirrored into a Zustand store (`usePendingInviteStore`) once hydrated.
- Tokens longer than 7 days (`7 * 24 * 60 * 60 * 1000` ms from `savedAt`) are deleted automatically during hydration and before use.
- **Clear conditions**:
  - Successful invite acceptance (`200 OK`).
  - `410 TOKEN_USED` (for signed-in users, only after refetching `GET /api/v1/me` so query state reflects current memberships).
  - Tapping `"Not now"` on any invite or wrong-account screen.
  - Explicit Sign out or Sign out everywhere in Settings.
  - Exceeding the 7-day local retention window.
- **Preserve conditions**:
  - `"Sign out and switch account"` on the `403 FORBIDDEN` wrong-account screen preserves the pending invite across logout.
  - Recoverable errors (`429 RATE_LIMITED`, `503` service unavailable, `500` server error, network/timeout errors, `403 EMAIL_NOT_VERIFIED`, and `401 UNAUTHENTICATED`) preserve the pending invite for retry or re-authentication.

### 2. Auth Gate and Deep Link Route (`/invite`)
- `app/src/app/invite.tsx` handles `rota://invite?token=...`. Incoming tokens are validated against `^[A-Za-z0-9_-]{1,128}$` via `parseTokenParam`, persisted immediately, and stripped from route params via `router.setParams({ token: undefined })`.
- Missing or invalid tokens (with no stored invite) route quietly to `/login` when signed out or `/home` when signed in.
- The root auth gate (`app/src/app/index.tsx`) waits for splash minimum time, auth bootstrap, onboarding read, and pending-invite hydration, then routes any active pending invite to `/invite` before checking `/create-team`, `/home`, `/login`, or `/onboarding`.
- Both `login.tsx` and `magic.tsx` check for an active pending invite upon sign-in/verification and route to `/invite` before `/home`. `useTeamRouteSync` and `create-team.tsx` also defer to `/invite` when a pending invite exists.

### 3. Signed-Out Preview and Locked Email on Sign-Up / Login
- When signed out on `/invite`, the app calls `POST /api/v1/invites/preview`, caches `{ email, role, teamName }`, renders `"You're invited"` with `"Join {teamName} as {Role}."` and `"Invite for {email}"`, and offers `"Create account"`, `"Sign in"`, and `"Not now"`. Choosing `"Create account"` or `"Sign in"` sets `autoAccept: true`.
- When a pending invite has a preview email, `signup.tsx` and `login.tsx` prefill the email field in read-only mode (`"This invite is for this email address."`) so users cannot register or sign in with the wrong address by mistake.

### 4. Signed-In Acceptance and Error Flows
- When `autoAccept` is `true`, `/invite` submits `POST /api/v1/invites/accept` immediately (guarded by a single-flight ref against double submission).
- When `autoAccept` is `false` (an already signed-in user opened the invite link), `/invite` loads the preview first and asks `"Join {teamName}?"` with `"Join {teamName} as {Role}."`, `"Invite for {email}"`, `"Signed in as {email}"`, and explicit confirmation (`"Join team"` or `"Not now"`).
- On success (`200 OK`), the app clears the pending invite, sets `activeTeamId` to the joined team, queues `"You joined {teamName}."` via Zustand toast state, invalidates and refetches `GET /api/v1/me` and team members, and navigates to `/home`.
- On `410 TOKEN_USED` on `/invite`, the app shows `"This link is no longer valid"` with body `"This invite may have expired or been cancelled. Ask the team Owner to send you a new one."` and a single `"Continue"` button (no second button and no in-app new-invite request), routing to `/login` when signed out, `/home` when signed in with a team, or `/create-team` when signed in with no team.
- On `403 FORBIDDEN`, the app renders a fixed-copy wrong-account screen with title `"Wrong account"` and message `"This invite was sent to a different email address."` alongside `"Sign out and switch account"` and `"Not now"`, without leaking the invited email or team name.
- On `403 EMAIL_NOT_VERIFIED`, the app stores `user.email` in `pendingEmailStore` and routes to `/verify-email-needed`.
- On `401 UNAUTHENTICATED`, errors stay quiet without clearing the pending invite.

## Consequences

- `docs/PRD.md` Section 14.4 and changelog row `1.17`, `.agents/rules/mobile-app.md` Sections 2 and 3, and `AGENTS.md` Version `2.19`, Section 11.2, and changelog row `2.19` document pending invite persistence in `expo-secure-store` and its Zustand flow state.
- Existing components (`Screen`, `TopAppBar`, `StatusBadge`, `Button`, `Alert`, `CircularProgress`, `InvalidLink`, `Snackbar`, `TextField`) compose all screens with no changes to `docs/design-system/` or native Android config.
