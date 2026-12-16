M3 chip: assist, filter, input, suggestion.

```jsx
<Chip type="filter" label="Baristas" selected />
```

Filter chips (`type="filter"`) use the full pill radius (`shape.full`) and a `1 dp` `outlineVariant` stroke when unselected (matching input fields). Selected filter chips use the `secondaryContainer` fill only with no tick and no dark outline. Assist, input, and suggestion chips keep `8 dp` corners (`16 dp` with avatar) and the `outline` stroke when unselected. Note: Schedule cards and `ShiftDetailSheet` shift status indicators (`"Offer pending"`, `"Needs cover"`, `"Open"`) use `StatusBadge` rather than `Chip` (Decision 0059).


