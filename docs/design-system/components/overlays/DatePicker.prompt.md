M3 date picker (single/range, docked or in a dialog, Monday week start) plus 24-hour TimePicker (input mode).

```jsx
<DatePicker value={new Date()} weekStart={1} />
```

Selected header date uses `"Monday, 7 December"` (`cccc, d MMMM`) and day cell accessibility labels use `"Mon, 7 Dec 2026"` (`ccc, d MMM yyyy`), always with a comma after the weekday. Selection uses fill only (`buttonFilledBgAccessible` with `onPrimary`), with no check tick. Also exports `TimePicker({hours, minutes, use24h, onChange})`.
