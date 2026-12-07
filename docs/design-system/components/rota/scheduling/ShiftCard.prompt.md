Rota shift card plus ShiftBlock (calendar event) and StatCard.

```jsx
<ShiftCard title="Opening Prep" startsAt={startsAt} endsAt={endsAt} teamTimeZone="America/New_York" contextDayKey="2026-12-09" assigneeEmail="olivia.owner@example.com" isMine />
```

Displays a 4 dp accent rail, 24-hour `TimeRange` (with `"Ends next day"` / `"Started previous day"` hints when crossing midnight in the team time zone), shift title, `Avatar` (`24 dp`) + assignee email or `"Unassigned"` (replaces `"Needs someone"`), `"Your shift"` badge (`mine`) for any role when assigned to the current user (or `"Unassigned"` badge on open shifts), and optional note. Also exports `ShiftBlock` and `StatCard({label, value, unit, delta, trend, icon})`.
