# 0056: Invite Link Paste Parsing, Paste Card Spacing, Lone Button Width, and Invite Email Line

Status: accepted
Date: 2026-12-15

## Context and Problem

1. Pasting real-world email invite links into `"Paste invite link"` on `Your invites` (`app/src/app/invites.tsx`) failed with `"Enter a valid invite link."` when the pasted text contained wrapped line breaks/spaces or zero-width characters inserted by Gmail, trailing sentence punctuation (`.` or `,`), a URL-encoded full URL (`https%3A%2F%2F...`), or a Google/Gmail redirect wrapper (`https://www.google.com/url?q=...`). Additionally, `?token=` returned `empty` instead of `missing`.
2. Lone buttons rendered inside `EmptyState` across auth screens (`Check your email` `"Resend link"`, `InvalidLink` `"Back to sign in"` and other states) and Schedule/Team/Swaps/Activity error/empty states had `24 dp` or `40 dp` horizontal margins (or intrinsic compact pill width without `fullWidth`) instead of filling the screen width with `16 dp` horizontal margins (`theme.spacing.screenPadding`).
3. The `TEAM_INVITE` email fallback line needed quotes around `"Paste invite link"` and `"the Rota app"` wording.

## Decisions

### 1. Invite link paste parsing (`parseInviteLinkInput` in `app/src/lib/deepLinkParams.ts`)
- Preserved strict security: `parseInviteLinkInput` extracts and validates ONLY the `[A-Za-z0-9_-]{1,128}` token locally via `parseTokenParam`. `invites.tsx` stores only that token in `expo-secure-store` (`savePendingInvite`), and `/invite` calls `POST /api/v1/invites/preview` and `POST /api/v1/invites/accept` against the configured API (`EXPO_PUBLIC_API_URL`) only. Pasted hosts are never contacted. No server change is needed.
- Parsing fixes in `parseInviteLinkInput`:
  - Strips zero-width characters (`\u200B-\u200D`, `\uFEFF`, `\u00AD`) and wrap line breaks/tabs/NBSP (`\r`, `\n`, `\t`, `\u00A0`), plus internal spaces only when the candidate matches an invite/URL scheme or `token=` query (keeping spaces rejected in arbitrary non-URL text such as `"not a valid link"`).
  - Strips wrapping angle brackets/quotes and trailing punctuation (`.`, `,`, `;`, `!`, `?`, `)`, `]`, `>`, `'`, `"`).
  - Decodes URL-encoded full URLs (`https%3A%2F%2F...`) and unwraps Google/Gmail redirect parameters (`q`, `url`, `u`, `target`, `redirect`, `dest`) recursively up to depth 3 without relying on host `URL` implementations stripping line breaks identically across Node and Hermes/React Native.
  - Returns `{ status: 'missing' }` when `?token=` is present with an empty value.

### 2. Paste card vertical spacing measurement (`app/src/app/invites.tsx`)
- Measured current vertical gaps inside `paste-invite-card` (kept unchanged):
  - Label `"Paste invite link"` to input field box: `4 dp` (`TextField.styles.labelRow` `marginBottom: 4`).
  - Paste input field (`TextField`) to `"Continue"` button: `12 dp` card flex `gap` (`PASTE_CARD_FIELD_GAP = spacing.space12`) plus `4 dp` bottom `marginVertical` on `TextField`'s outer wrapper = `16 dp` total visual gap between the input box and button.
- Extracted `PASTE_CARD_FIELD_GAP` as a named exported constant referencing `spacing.space12`.

### 3. Full-width `16 dp` rule for lone screen buttons
- Any lone button sitting directly on a screen (not inside a card, not inside a bottom sheet, not in a multi-button horizontal row, and excluding plain text-style links) spans full screen width minus `16 dp` horizontal margin per side (`theme.spacing.screenPadding`).
- Fixed the clear cases by removing `EmptyState`'s extra `24 dp` inner horizontal padding (`style={{ paddingHorizontal: 0 }}`), ensuring `16 dp` outer wrapper padding, and adding `fullWidth`:
  - `CheckYourEmail` (`app/src/app/check-email.tsx`): `40 dp` (`16 + 24`) -> `16 dp`.
  - `InvalidLink` (`app/src/components/auth/InvalidLink.tsx`, used by `magic.tsx`, `reset.tsx`, `invite.tsx`): `40 dp` (`16 + 24`) -> `16 dp`.
  - `ScheduleScreen` (`app/src/app/home/schedule.tsx`): `schedule-me-error-state` (`24 dp` + narrow -> `16 dp` `fullWidth`), `schedule-error-state` (`40 dp` + narrow -> `16 dp` `fullWidth`), `schedule-empty-my-shifts` (`40 dp` + narrow -> `16 dp` `fullWidth`), `schedule-empty-day` (`40 dp` + narrow -> `16 dp` `fullWidth`).
  - `TeamScreen` (`app/src/app/home/team.tsx`): `team-error-state` (`40 dp` + narrow -> `16 dp` `fullWidth`).
  - `SwapsScreen` (`app/src/app/swaps.tsx`): `swaps-me-error-state` (`24 dp` + narrow -> `16 dp` `fullWidth`), `swaps-error-state` (`40 dp` + narrow -> `16 dp` `fullWidth`).
  - `ActivityScreen` (`app/src/app/home/activity.tsx`): full-screen `activity-error` (`24 dp` + narrow -> `16 dp` `fullWidth`).
- Left unchanged pending owner confirmation: `onboarding.tsx` (`24 dp` editorial slide margin matching header and illustration stage), `invites.tsx` compact inline `your-invites-error` (`32 dp` above paste card), `team.tsx` compact section `pending-invites-error` (`32 dp`), and `activity.tsx` pagination footer `activity-next-error` (`16 dp`, compact).

### 4. Invite email fallback line (`server/src/lib/email/templates.ts`)
- Updated `TEAM_INVITE` fallback copy in both plain text and HTML (`&quot;Paste invite link&quot;`):
  `If the button above does not work, copy the link below. Paste it into the "Paste invite link" box in the Rota app, or into your phone's browser:`
- Other email templates (`VERIFY_EMAIL`, `MAGIC_LINK`, `PASSWORD_RESET`, `SIGNUP_EXISTING_ACCOUNT`) remain unchanged.

## Consequences

- Wrapped, punctuated, encoded, and Google-redirected invite links extract the token safely client-side and follow the standard `/invite` preview and accept API path.
- Auth and data error/empty lone buttons share consistent `16 dp` screen margins across the app.
- Normal server deploy publishes the updated `TEAM_INVITE` copy; no database migration is required.
