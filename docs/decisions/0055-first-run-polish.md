# 0055: First-Run Polish (Copy, Gradient Expansion, Layout, Contrast, and Emails)

Status: accepted
Date: 2026-12-15

## Context and Problem

After Decision 0054 shipped the first-run choice screen (`/start`), `/invites`, and teamless tab states, phone testing surfaced visual and usability polish gaps:
1. The teamless tab buttons had `40 dp` horizontal margins (`16 dp` outer wrapper plus `24 dp` inside `EmptyState`) instead of matching `Create team`'s `16 dp` (`screenPadding`) margin, and Schedule/Team/Activity shared one generic `"You are not on a team yet"` message.
2. `/start` used the approved soft cyan top wash (`GradientBackground`), while `Create team`, `Your invites`, and the in-app `Splash` still used flat white headers or flat backgrounds.
3. Moving `Create team` and `Your invites` onto `GradientBackground` lowered light-mode contrast for `onSurfaceVariant` (`#64748B`, `4.08:1` to `4.45:1` above `40%` height) and exposed `BrandMark`'s dark-mode hard-coded `#FFFFFF` on `#57D6F7` (`1.70:1`).

This decision amends Decision 0054. No new features or database migrations are added.

## Decisions

### 1. Teamless tab copy and full-width button margins (`TeamlessEmptyState`)
- Replaced the single shared title/body with tab-specific copy inside `app/src/components/rota/people/TeamlessEmptyState.tsx`:
  - **Team tab:** `"No team yet"` / `"Create a team or join one with an invite."`
  - **Schedule tab:** `"No schedule yet"` / `"Once you have a team, your shifts will show up here."`
  - **Activity tab:** `"No activity yet"` / `"Once you have a team, updates will show up here."`
  - **Settings tab:** unchanged.
- Button width fix: kept `paddingHorizontal: theme.spacing.screenPadding` (`16 dp`) on `TeamlessEmptyState`, overrode `EmptyState` horizontal padding to `0` (removing the extra `24 dp` inset that caused `40 dp` / ~110 px margins on a 1080 px 2.75x display), and gave `EmptyState`'s `actionsRow` `width: '100%'` so `Create a team` and `Join a team` span the full inner width (`16 dp` per side, matching `Create team`).
- Updated `docs/PRD.md` section 14.1 (`Teamless home` row) to match the new copy.

### 2. GradientBackground on Create team, Your invites, and Splash
- `GradientBackground` (`0%` `entryWashStart` to `45%` `entryWashEnd`) now wraps four screens: `/start`, `/create-team`, `/invites`, and the in-app `Splash` (`app/src/components/brand/Splash.tsx`). It is not applied elsewhere.
- Native splash (`app/app.json` `expo-splash-screen`) is unchanged and remains a separate follow-up requiring a new artwork asset from the owner and a native rebuild.
- **BrandMark follow-up (owner brand decision):** `BrandMark` (`app/src/components/brand/BrandMark.tsx`) keeps `#FFFFFF` text on `theme.colors.primary` unchanged because it is the shared brand logo (`2.70:1` light `"R"` on `#0EACCC` under `AX-01`; `2.59:1` `#0EACCC` square on `#F7FBFC` / `2.31:1` on `#D2F3FF`). In dark mode, `#FFFFFF` on `#57D6F7` measures `1.70:1` (`#57D6F7` square vs `#111418` center is `10.88:1`, vs `#002F39` top is `8.44:1`), recorded here as an open brand follow-up for the owner.

### 3. Contrast on the wash (`onGradient` opt-in props) and measured ratios
- Supporting text on `Create team` and `Your invites` uses `theme.colors.onPrimaryContainer` (`#004E5E` light, `#B0ECFF` dark), matching `/start` (`8.00:1` to `8.95:1` light; `11.11:1` to `14.32:1` dark).
- `TextField` (`app/src/components/inputs/TextField.tsx`) and `SelectField` (`app/src/components/inputs/SelectField.tsx`) add an opt-in `onGradient?: boolean` prop (default `false`):
  - When `true`, resting labels, `(optional)` markers, helper text, and character counters outside the white input box use `theme.colors.onPrimaryContainer` (`8.00:1+` light, `11.11:1+` dark). Default `onSurfaceVariant` stays unchanged for all other screens.
  - Applied on `Create team`'s `Team name` and `Time zone` fields. Not applied inside `Your invites`'s `paste-invite-card`, which sits on opaque `cardSurface` (`#FFFFFF` light = `4.76:1` for `#64748B`, `17.85:1` for `#0F172A`; `#191C20` dark).
  - Error text keeps `theme.colors.textError`: light `#B02B38` measures `5.54:1` at `0%` `#D2F3FF` and `6.21:1` at `45%` `#F7FBFC`; dark `#FFB3B2` measures `8.42:1` at `0%` `#002F39` and `10.85:1` at `45%` `#111418`.
- `EmptyState` (`app/src/components/feedback/EmptyState.tsx`) adds an opt-in `onGradient?: boolean` prop (default `false`):
  - When `true`, the neutral icon circle uses `theme.colors.cardSurface` (`#FFFFFF` light / `#191C20` dark) so it separates cleanly from the wash (`1.17:1` / `1.19:1` vs wash start), `onSurfaceVariant` icon maintains `4.76:1` light / `10.05:1` dark (above the 3:1 UI threshold), and description text uses `onPrimaryContainer` (`8.00:1+` light / `11.11:1+` dark). Used on `Your invites` empty and load-error states.

### 4. Right circular X close button, header alignment, pinned CTA, and paste card
- **Header (`FirstRunHeader`):** `Create team` and `Your invites` remove `TopAppBar` (and its white bar background) so `GradientBackground` reaches under the status bar. Both use the shared `FirstRunHeader` component (`app/src/components/rota/people/FirstRunHeader.tsx`):
  - Right-aligned `48 x 48 dp` circular close button (`accessibilityRole="button"`, `accessibilityLabel="Close"`, `cardSurface` fill, `1 dp` `outlineVariant` stroke, `onSurface` close icon `17.85:1` light / `13.23:1` dark), replacing both the left `X` on `Create team` and the back arrow on `Your invites`. Caller return routing (`/start` or `/home/*`) and Android hardware Back behavior stay unchanged.
  - Title (`headlineLarge`, `onBackground`) and supporting text (`bodyLarge`, `onPrimaryContainer`) sit at `insets.top + 72 dp` (`16 dp + 48 dp + 8 dp`), matching `"Welcome to Rota"` (`insets.top + 24 dp + 48 dp`) in `start.tsx`.
- **Create team pinned footer (`KeyboardAwareScreen` `footer`):** The `"Create team"` filled `large` button sits in a pinned bottom footer (`paddingBottom: max(24 dp, bottomInset + 16 dp)` when closed; `keyboardHeight + bottomInset + 16 dp` when the keyboard is open), keeping it above the Android navigation bar and above the soft keyboard.
- **Your invites paste card (`paste-invite-card`):** Supporting text is `"Accept an invite to join a team."`. The divider above the paste section is removed. The `"Paste invite link"` `TextField` and full-width `variant="tonal"` `size="sheet"` (`48 dp`) `"Continue"` button (`onSecondaryContainer` on `secondaryContainer`, `7.22:1` light and dark) sit together inside one `cardSurface` card with `outlineVariant` border and `cardRadius` (`16 dp`).

### 5. Email template polish (`server/src/lib/email/templates.ts`)
- All 5 production templates rendered by `renderEmailTemplate` (`VERIFY_EMAIL`, `MAGIC_LINK`, `PASSWORD_RESET`, `SIGNUP_EXISTING_ACCOUNT`, `TEAM_INVITE`) change the primary CTA anchor `border-radius` from `8px` to `9999px` (pill shape), keeping `#0EACCC` background, `#FFFFFF` text, `12px 24px` padding, and existing labels. Known client quirk: some desktop email clients (notably Outlook on Windows) ignore CSS `border-radius` and render square corners.
- `TEAM_INVITE` only replaces both HTML and plain-text fallback copy before the link with: `"If the button above does not work, copy the link below. Paste it into the Paste invite link box in Rota, or into your phone's browser:"`. All other email template text and `VERIFY_EMAIL` fallback text remain unchanged.

## Consequences

- Light and dark contrast passes `4.5:1` (text) and `3:1` (non-text icons) for all gradient-surface controls covered by `onGradient` and `onPrimaryContainer`; `BrandMark` remains unchanged pending an owner brand decision for dark mode (`1.70:1`).
- `FirstRunHeader` and `KeyboardAwareScreen` footer support are additive and leave non-first-run forms untouched.
- Requires follow-up alignment in `.agents/rules/design-system.md` (gradient list expansion beyond `/start`, if approved separately).
