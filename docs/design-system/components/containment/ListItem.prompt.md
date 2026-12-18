M3 list item (1/2/3-line) plus Divider.

```jsx
<ListItem leadingIcon="notifications" headline="Shift reminders" supporting="1 hour before" trailingIcon="chevron_right" />
```

Also exports `Divider({inset, vertical})`. The Android horizontal Divider defaults to 1 dp high, full width, with `outlineVariant` fill and zero inset. Selected rows use secondary-container fill and accessibilityState.selected, with no trailing check icon. Optional `accessibilityLabel` is forwarded to interactive rows only. ReactNode `trailing` elements (including `StatusBadge` pills on pending invite rows) sit inside a centered wrapper (`alignItems: 'center'`, `justifyContent: 'center'`) so they align to the vertical center of the row's text block across both 1-line and 2-line rows.

## Activity separators

Activity uses FlashList 2.3.3 ItemSeparatorComponent with the existing Divider. It spans the row content width inside the list's 16 dp side padding. FlashList inserts it only between items: none above the first, below the last, or in a one-row list. A wrapper sets accessible=false, importantForAccessibility="no-hide-descendants" and accessibilityElementsHidden so the line and its descendants are not read aloud. It has no text or font-dependent height.

Source: `app/src/app/home/activity.tsx`. See [ActivityScreen](../rota/scheduling/ActivityScreen.prompt.md).
