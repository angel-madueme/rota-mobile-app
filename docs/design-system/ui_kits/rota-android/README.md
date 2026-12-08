# Rota Android UI kit

Interactive Material 3 click-through of the Rota Android app. It's built from the design-system components in `components/` (loaded through `components/_preview.js`) and runs on compact windows (412×892).

- `index.html`: the shell. Switch Owner/Manager/Staff, Light/Dark and Online/Offline, or replay the sign-in flow. Your choices are saved in localStorage.
- `App.jsx`: routing, snackbar and the bottom bar. Every role gets four tabs: Schedule, Activity, Team and Settings. Billing opens from the Team tab and is Owner only.
- `ManagerScreens.jsx`: Schedule tab (weekly schedule, list and timeline; My shifts filter and Swaps icon button), create/edit shift, Swaps screen (Pending, Approved, Declined, Cancelled filter chips), Team tab, billing (Owner only).
- `ShiftDetails.jsx`: shift details sheet (`Request swap` CTA and pending swap summary) and Request swap sheet (`RequestSwapSheet`).
- `AuthScreens.jsx`: welcome, sign up, log in, magic link sent and landing (incl. expired link), forgot and reset password, create team, accept invite, member detail (Owner only).
- `MoreScreens.jsx`: Activity tab (shift, swap and member events, the same for every role; loading, empty, error, offline, end of list), Settings tab, choose plan and seats with a quote that says whether the change applies now or at the end of the period, checkout result, billing history (Owner only), restricted-team banner, no longer available.
- `data.js`: sample data for Harbour Street Café, week of 12–18 Oct 2026.
- `android-frame.jsx`: device bezel starter, modified so its content area is the positioning context for dialogs and sheets.

The full list of templates still to build is in `guidelines/coverage.md`.
