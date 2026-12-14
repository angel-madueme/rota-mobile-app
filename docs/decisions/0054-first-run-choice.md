# 0054: First-Run Choice Screen, Your Invites Flow, and Teamless Tab Access

Status: accepted
Date: 2026-12-14

## Context and Problem

Previously, a signed-in user with a verified email and zero team memberships was forced directly onto `/create-team` with no way into the main app, no in-app way to view pending invites without clicking an email deep link, and a Sign out button on Create team as the only escape. Teamless users also hit `/create-team` if their last team was removed.

## Decisions

### 1. First-run fork screen (`/start`)
- Shown on login, sign-up/verification, and cold launch for a signed-in user with a verified email and zero memberships (unless an active deep-linked invite in `pendingInviteStore` routes to `/invite` first, which retains priority).
- Exact copy: title `"Welcome to Rota"`, subtitle `"How would you like to start?"`, Card 1 `"Create a team"` / `"Plan shifts and invite your staff."` (`user-plus` icon tile), Card 2 `"Join a team"` / `"Accept an invite and see your shifts."` (`mail` icon tile), and bottom link `"Skip for now"`.
- Cards are single-tap targets with chevrons (no radio buttons, no Continue button, role always comes from the server invite).
- Card 2 calls `GET /api/v1/invites/pending` and shows `"1 invite waiting for you."` or `"N invites waiting for you."` when invites exist; failures fall back silently to `"Accept an invite and see your shifts."`.
- `"Skip for now"` uses `textPrimaryAccessible` with at least 48 dp touch target height.

### 2. Session-only Skip and teamless tab access
- `"Skip for now"` is stored strictly in memory in `useAuthStore` (`firstRunSkippedUserId`) and never written to `expo-secure-store` or `AsyncStorage`. A cold launch with no teams shows `/start` again. The skip marker clears when the user creates or joins a team.
- Teamless users can enter `/home` with the fixed tab order Schedule, Team, Activity, Settings.
- `useTeamRouteSync` no longer redirects teamless users inside `/home` to `/create-team`. `HomeTabsLayout` only holds briefly on splash when `needsFirstRunCheck` is true right after launch/login/verify so fresh teamless users move cleanly to `/start` without flashing empty tabs.
- Schedule, Team, and Activity show one shared empty state when teamless (`"You are not on a team yet"`, `"Create a team or join one with an invite."`, and two `large` buttons: `"Create a team"` and `"Join a team"`). Settings renders account info and Sign out normally.
- **FR-UI-01 exception**: When `hasNoTeams` is true, Schedule, Team, and Activity render this fixed teamless empty state directly instead of separate skeleton, retry-error, and offline states.
- **Last team removed inside `/home`**: When a user already inside `/home` loses their last team, they stay inside `/home` and see `RemovedFromTeamDialog` with updated body text `"You can create a team or join one with an invite."`, amending decision 0045's redirect to `/create-team`.

### 3. Create team and Your invites navigation
- `Create team` (`app/src/app/create-team.tsx`) uses `TopAppBar` with title `"Create team"` and a top-left `X` close button (matching `ShiftFormModal`), plus Android `BackHandler` support, returning to the caller (`/start` or the `/home/*` tab). The old `"Waiting for an invite?"` helper text and `"Sign out"` button are removed.
- `"Your invites"` (`app/src/app/invites.tsx`) uses `TopAppBar` with title `"Your invites"` and a back arrow returning to the caller (`/start` or `/home/*`). It lists active pending invites (team name, `Manager` or `Staff` badge, `Accept` button with double-tap guard), shows empty state `"No invites yet"` / `"Invites sent to your email show up here. Ask your manager to send one."`, and provides `"Paste invite link"` + `"Continue"` reusing `parseInviteLinkInput` and `/invite`.

### 4. Pending invites server endpoints and index follow-up
- Because `invites` stores only `tokenHash` (not plaintext tokens), in-app acceptance uses `inviteId` rather than `token`:
  - `GET /api/v1/invites/pending`: requires verified caller (`403 EMAIL_NOT_VERIFIED` if unverified), fail-closed Redis rate limits (60/hr IP, 60/hr user; returns HTTP `503` `INTERNAL` if Redis is down), returns minimum fields `{ id, teamName, role }[]` newest first.
  - `POST /api/v1/invites/:inviteId/accept`: requires verified caller checked before any invite lookup (`403 EMAIL_NOT_VERIFIED`), shares `inviteAcceptRateLimit` (30/hr IP, 20/hr user, fail-closed `503`), locks the invite row with `FOR UPDATE`. Returns `404 NOT_FOUND` when missing or addressed to another email (differing intentionally from token-based `POST /invites/accept`, which returns `403 FORBIDDEN` on wrong email, so callers cannot probe invite IDs or states), and returns `410 TOKEN_USED` when the caller's own invite is expired, revoked, accepted, or the team is gone. Bumps `rosterver:<teamId>` post-commit when creating a membership.
- **No migration**: Queries match lowercased email without a new global schema migration now. Adding a standalone `[email]` index on `invites` is noted as a future follow-up if invite table volume grows.

### 5. Soft top wash gradient design-system exception (`GradientBackground`)
- Updates `docs/design-system/readme.md` background rule from `"flat colour only"` to `"flat colour by default, plus one approved soft top wash for entry screens"`, applied today only to `/start` via `app/src/components/layout/GradientBackground.tsx` using `react-native-svg` `LinearGradient` (`0%` `entryWashStart` to `45%` `entryWashEnd`).
- Subtitle on `/start` uses `onPrimaryContainer` (`#004E5E` light / `#B0ECFF` dark) instead of `onSurfaceVariant` so contrast stays well above 4.5:1 across the visible top cyan wash without lightening the wash.
- Palette values and contrast:
  - Light mode: `entryWashStart` = `tonalPalettes.primary[94]` (`#D2F3FF`) -> `entryWashEnd` = `lightColors.background` (`#F7FBFC`), `1.12:1` wash difference. Measured contrast on `#D2F3FF`: `15.31:1` (`onBackground` `#0F172A`), `8.00:1` (`onPrimaryContainer` `#004E5E`), `17.85:1` / `4.76:1` inside `cardSurface` (`#FFFFFF`), `6.24:1` (`textPrimaryAccessible` `#00677C` on `#F7FBFC`).
  - Dark mode: `entryWashStart` = `tonalPalettes.primary[17]` (`#002F39`) -> `entryWashEnd` = `darkColors.background` (`#111418`), `1.29:1` wash difference. Measured contrast on `#002F39`: `11.08:1` (`onBackground` `#E1E2E8`), `11.11:1` (`onPrimaryContainer` `#B0ECFF`), `13.23:1` / `10.05:1` inside `cardSurface` (`#191C20`), `10.88:1` (`textPrimaryAccessible` `#57D6F7` on `#111418`).
- Rule follow-up note for Angel: `.agents/rules/design-system.md` (Section 8 accessibility note vs approved gradient exception, plus listing `GradientBackground`) and `.agents/rules/mobile-app.md` (Section 4 teamless empty state exception) remain unchanged in `.agents/` pending explicit rule-sync approval.

## Consequences

- Verified teamless users get clear onboarding choices without losing access to team creation, invite redemption, or Settings Sign out.
- No database migration or new third-party package is required.
- Previous `/create-team` redirect tests and RemovedFromTeamDialog copy expectations were updated to reflect `/start` and in-home teamless tabs.
