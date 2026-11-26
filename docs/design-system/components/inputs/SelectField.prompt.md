M3 exposed dropdown menu; `searchable` makes it an autocomplete.

```jsx
<SelectField label="Role" options={["Barista","Supervisor"]} value="Barista" />
```

Use for 5+ options; fewer → radio group or segmented button.

In-flow open list: renders in normal layout flow directly below the field (not floating/absolute), capped at 6 rows (minimum 3 rows when vertical space is tight; shrinks to match row count when fewer items match) and scrolls internally. Rows keep a 48dp minimum height and grow with font scale. When opened, the parent scroll container scrolls only as needed so the open list fits above the keyboard while leaving at least 24dp below the top safe area.
