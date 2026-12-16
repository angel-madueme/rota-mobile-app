Rota shift card (`app/src/components/rota/scheduling/ShiftCard.tsx`) plus `ShiftBlock` (calendar event) and `StatCard` in the UI kit.

```jsx
<ShiftCard title="Opening Prep" startsAt={startsAt} endsAt={endsAt} teamTimeZone="America/New_York" contextDayKey="2026-12-09" assigneeEmail="olivia.owner@example.com" isMine pendingSwapState="optimistic" />
```

Displays a `4 dp` accent rail (colored by mine, unassigned, or assigned shift, never swap or cover state), top row with 24-hour `TimeRange` on the left (`"Ends next day"` / `"Started previous day"` hints when crossing midnight in the team time zone) and a right-aligned `badgeStack` (`alignItems: 'flex-end'`, `4 dp` gap) on the right, shift title, `24 dp` `Avatar` + assignee email or `"Unassigned"`, and optional note. `badgeStack` renders `"Your shift"` (`mine`) when assigned to the current user, at most one future cover `StatusBadge` (`Offer pending` > `Needs cover` > `Open` when `startsAt > now`, replacing `"Unassigned"` on future unassigned shifts while started/past unassigned shifts keep `"Unassigned"`), plus an optional `swap-pending` `StatusBadge`: `"Swap requested"` when `pendingSwapState === 'optimistic'` or `"Awaiting approval"` when `pendingSwapState === 'pending'`. Also exports `ShiftBlock` and `StatCard({label, value, unit, delta, trend, icon})`.
