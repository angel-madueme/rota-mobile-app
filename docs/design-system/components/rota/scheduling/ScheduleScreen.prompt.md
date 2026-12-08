Rota Schedule tab screen for Owner, Manager, and Staff, displaying the active team's weekly shifts in the team time zone.

```jsx
<ScheduleScreen />
```

Layout from top to bottom:
1. Two-line `TopAppBar` (`80 dp` height so the title starts `18 dp` below the status bar): `title` is the active team name, `subtitle="Schedule"`, and two vertically centered trailing icon actions: `"Swaps"` (`swap_horiz`) to the left opening `/swaps`, followed by `"Switch team"` (`chevron-down`) opening `TeamSwitcherSheet`.
2. Optional fallback info `Alert` (`tone="info"`) when `team.timeZone` is missing: `"This team has no time zone configured. Showing times in your device time zone ({zone})."`
3. Monday-first `WeekSelector` showing the week range (`"7 Dec - 13 Dec"`), shift-count dots (up to 3 per day), and a `labelSmall` team time zone caption (`onSurfaceVariant`) next to the range.
4. Day heading and filter bar (`16 dp` horizontal padding, `8 dp` vertical padding, `1 dp` bottom `outlineVariant`): selected day heading on the left (`titleSmall`, formatted `"Monday, 7 December"` with a comma after the weekday) and a `"My shifts"` filter `Chip` on the right (fill-only selection, no tick; filters locally with zero network calls).
5. Scrollable shift card list (`12 dp` gap): `ShiftCard` items sorted chronologically in the team time zone, showing 24-hour times, duration, `"Ends next day"` and `"Started previous day"` hints when spanning midnight, assignee `Avatar` (`24 dp`) + email or `"Unassigned"`, `"Your shift"` badge (`mine`) for any role when assigned to the current user (or `"Unassigned"` badge on open shifts), and stacked pending swap badge (`"Swap requested"` optimistically after submitting `RequestSwapSheet`, settling to `"Awaiting approval"`). Tapping a card opens `ShiftDetailSheet`, which can open `RequestSwapSheet`.
6. Icon-only `+` `FAB` (`icon="add"`, `ariaLabel="Add shift"`, bottom-right `16 dp`), shown to Owner and Manager only.

States and copy:
- Loading: three `88 dp` `Skeleton` placeholders.
- Load error: `EmptyState` (`tone="error"`, `title="Could not load schedule"`, filled `"Retry"` button, `"Could not load the schedule right now. Check your connection and try again."`).
- Empty with `"My shifts"` active: `EmptyState` (`title="No shifts for you on this day"`, outlined `"Show all shifts"` button, `"Clear the My shifts filter to view the whole team schedule."`).
- Empty without filter: `EmptyState` (`title="No shifts scheduled"`, `"Add a shift for this day to get your team started."` + filled `"Add shift"` button for Owner/Manager, or `"Nothing is scheduled for this day yet."` for Staff).
- Outcome `Snackbar` toasts (`12 dp` corners, `16 dp` side/bottom offsets): `"Shift added."`, `"Shift updated."`, `"Shift deleted."`, `"That shift is no longer available."`, plus swap creation error snackbars defined in `components/feedback/Snackbar.prompt.md`.
