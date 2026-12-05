M3 list item (1/2/3-line) plus Divider.

```jsx
<ListItem leadingIcon="notifications" headline="Shift reminders" supporting="1 hour before" trailingIcon="chevron_right" />
```

Also exports `Divider({inset, vertical})`. Selected rows use secondary-container fill and accessibilityState.selected, with no trailing check icon. Optional `accessibilityLabel` is forwarded to interactive rows only.
