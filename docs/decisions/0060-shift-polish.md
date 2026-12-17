# 0060: Shift Sheet, Form Header, Feedback Alignment, and Sign-In Transition Polish

Status: accepted
Date: 2026-12-17

## Context and Problem

After Milestone 4 Shift Cover Part B (Decision 0059), real-device testing identified seven UI polish issues across the shift form, shift detail sheet, swap request sheet, shared error containers, and sign-in transition:

1. `ShiftFormModal` (`"New shift"` / `"Edit shift"`) still used `TopAppBar` with a left `X` and inline scroll-body buttons instead of the right circular close button and keyboard-aware pinned bottom footer used on `Create team`.
2. `ShiftDetailSheet` mixed tonal purple (`"Ask for cover"`, `"Request swap"`) with outlined destructive actions (`"Cancel cover request"`, `"Withdraw offer"`, `"Decline"`) and filled `"Approve"` / `"Offer to cover"`.
3. `RequestSwapSheet`'s top shift summary card showed an unnecessary border stroke around the white surface inside an already-padded sheet.
4. `ShiftDetailSheet` allowed `OWNER` and `MANAGER` users to tap header `Edit shift` and `Delete shift` icon buttons even after a shift had ended (`endsAt <= now`).
5. `Alert` aligned its leading icon, message column, and dismiss `X` to the top (`flex-start` plus `marginTop: 2`), and Android `Snackbar` text could sit slightly off vertical center due to default font padding.
6. Signing in via login, verification link (after signup), or magic link triggered `setSession()` with `needsFirstRunCheck: true` and routed to `/home`, causing `HomeTabsLayout` to flash `Splash` while `GET /api/v1/me` resolved.

## Choices

### 1. Shift form header and pinned bottom footer (`ShiftFormModal.tsx`)
- Replaced `TopAppBar` with `FirstRunHeader` (title only, no supporting text, right-aligned `48 x 48 dp` circular close button on `cardSurface` with `1 dp` `outlineVariant` stroke and `accessibilityLabel="Close"`, `headlineLarge` title `"New shift"` or `"Edit shift"` at `insets.top + 72 dp`, and plain `theme.colors.background`). Hardware Back and unsaved-close behavior stay unchanged.
- Moved `"Add shift"` / `"Save shift"` (and destructive outlined `"Delete shift"` directly under `"Save shift"` in edit mode, `12 dp` gap, max two buttons, `size="large"`, `fullWidth`) into `KeyboardAwareScreen`'s `footer` so CTAs lift above the soft keyboard and stay clear of the Android navigation bar.

### 2. Shift details footer button hierarchy (`ShiftDetailSheet.tsx`)
- Amends Decision 0059 and the earlier rule setting `"Request swap"` to tonal purple for all roles. Removed all `variant="tonal"` and `destructive` props from `ShiftDetailSheet` footer buttons, keeping `size="sheet"` (`48 dp` minimum height) and `SheetActions` rules:
  - Assigned, can ask for cover (`startsIn >= 60 min`): `"Request swap"` (`filled` primary) and `"Ask for cover"` (`outlined` secondary).
  - Assigned, inside 60-minute cut-off: `"Request swap"` alone (`filled`).
  - Assigned, cover requested: `"Cancel cover request"` alone (`outlined`).
  - Other member, open shift, no pending offer: `"Offer to cover"` alone (`filled`).
  - Pending offerer (Staff): `"Withdraw offer"` alone (`outlined`).
  - Owner/Manager, pending offer (not offerer): `"Approve"` (`filled` primary) and `"Decline"` (`outlined` secondary).
  - Owner/Manager who is also the offerer: `"Approve"` (`filled` primary) and `"Withdraw offer"` (`outlined` secondary).

### 3. Borderless shift summary in `RequestSwapSheet.tsx`
- Removed the `1 dp` `outlineVariant` border from `request-swap-shift-summary` while keeping `cardSurface` fill and `cardRadius` (`16 dp`). The member list box below keeps its `1 dp` `outlineVariant` stroke.

### 4. Hide edit and delete header actions on ended shifts (`ShiftDetailSheet.tsx`)
- Computed `hasEnded = !Number.isNaN(endMs) && endMs <= nowMs`. Header `Edit shift` and `Delete shift` `IconButton`s are hidden when `hasEnded` is true and remain visible for in-progress (`startsAt <= now < endsAt`) and future (`startsAt > now`) shifts. Server `PATCH` and `DELETE` shift endpoints remain untouched.

### 5. Vertical centering in shared feedback containers (`Alert.tsx`, `Snackbar.tsx`)
- Updated `Alert` container from `alignItems: 'flex-start'` to `alignItems: 'center'`, removed `marginTop: 2` from the leading icon, and centered the close button while keeping title, body, and action text left-aligned inside `bodyColumn`.
- Added `includeFontPadding: false` and `textAlignVertical: 'center'` to `Snackbar`'s message text inside its `alignItems: 'center'` row without altering padding, colors, or copy.

### 6. Show `Splash` only on cold start (`authStore.ts`, `home/_layout.tsx`)
- Added `firstRunCheckSource: 'cold_start' | 'sign_in' | null` to `useAuthStore`: `bootstrap()` sets `'cold_start'`, whereas `setSession()` (used by login, magic link, and email verification links after signup) sets `'sign_in'`.
- `HomeTabsLayout` renders `<Splash testID="home-loading-splash" />` only when `firstRunCheckSource === 'cold_start'`, rendering a flat-background `<CircularProgress size={48} testID="home-loading-spinner" />` during sign-in transitions while keeping `needsFirstRunCheck` routing to `/start` for teamless users intact.

## Consequences

- No server, database, migration, or package changes.
- Design-system prompts (`Button.prompt.md`, `ShiftFormModal.prompt.md`, `ShiftDetailSheet.prompt.md`, `RequestSwapSheet.prompt.md`, `Alert.prompt.md`, `Snackbar.prompt.md`) match the updated UI behavior.
- Tonal purple buttons remain untouched on `Your invites` (`Continue`) and developer/showcase controls (`settings.tsx`, `showcase.tsx`).
