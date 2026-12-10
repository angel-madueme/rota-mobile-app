# Rota Android UI kit

Interactive Material 3 click-through of the Rota Android app. It's built from the design-system components in `components/` (loaded through `components/_preview.js`) and runs on compact windows (412×892).

- `index.html`: the shell. Switch Owner/Manager/Staff, Light/Dark and Online/Offline, or replay the sign-in flow. Your choices are saved in localStorage.
- `App.jsx`: legacy prototype routing, snackbar and bottom bar. The shipped Android order is Schedule, Team, Activity, Settings for every role (decision 0052). Billing placement remains Team, Owner only, when billing ships.
- `ManagerScreens.jsx`: Schedule tab (weekly schedule, list and timeline; My shifts filter and Swaps icon button), create/edit shift, Swaps screen (Pending, Approved, Declined, Cancelled filter chips), Team tab, billing (Owner only).
- `ShiftDetails.jsx`: shift details sheet (`Request swap` CTA and pending swap summary) and Request swap sheet (`RequestSwapSheet`).
- `AuthScreens.jsx`: welcome, sign up, log in, magic link sent and landing (incl. expired link), forgot and reset password, create team, accept invite, member detail (Owner only).
- `MoreScreens.jsx`: legacy Activity prototype with sample events and state toggles, Settings tab, choose plan and seats with a quote that says whether the change applies now or at the end of the period, checkout result, billing history (Owner only), restricted-team banner, no longer available.
- `data.js`: sample data for Harbour Street Café, week of 12-18 Oct 2026.
- `android-frame.jsx`: device bezel starter, modified so its content area is the positioning context for dialogs and sheets.

The full list of templates still to build is in `guidelines/coverage.md`.

## Shipped Milestone 3 app

Use [ActivityScreen](../../components/rota/scheduling/ActivityScreen.prompt.md) and [SwapRequestCard](../../components/rota/people/SwapRequestCard.prompt.md) for current Android behavior. Web prototype source is unchanged in this docs-only sync.

Activity uses initial Avatars, stored emails, team-zone date/time below a wrapping sentence, and dividers only between rows. "Former team member" requires a successfully loaded roster. The prototype's names, icon dots, relative times, row taps, mark-all-as-read action, separate member event examples and offline feed state are not shipped Activity behavior. The app has seven shift/swap event types and no persisted offline feed.

The navigation indicator is a fixed 64 by 32 dp full-radius fill pill, with no tick. Filter chips are fully rounded; unselected chips use outlineVariant and selected chips use fill only. Pending swap cards show at most two actions under the role/requester rules. Their equal-width buttons stack with Approve first on label wrap or font scale >= 1.3.
