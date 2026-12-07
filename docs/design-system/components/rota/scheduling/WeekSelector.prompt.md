Rota weekly schedule header with Monday-first day selector (today outline, fill-only selection with no tick, shift count dots up to 3, optional `status` caption) plus `TimeRange`.

```jsx
<WeekSelector weekStart={mon} selected={today} status={timeZoneLabel} />
```

Day button accessibility labels format the weekday and date with a comma (`"Monday, 7 December, {count}, {today}"`). Also exports `TimeRange({start, end, locale, hour12, size})` using 24-hour times separated by an ASCII hyphen (`"09:00 - 17:00"`), compact duration (`"8h"` / `"8h 30m"`), and overnight hints `"Ends next day"` or `"Started previous day"`.
