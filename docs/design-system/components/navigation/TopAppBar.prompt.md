M3 top app bar (small, center, medium, large) incl. two-line small variant and contextual-selection mode.

```jsx
<TopAppBar title="Harbour Bistro" subtitle="Schedule" actions={[{icon:"chevron_down",label:"Switch team"}]} />
```

Rule: on every small top app bar, the title starts `18 dp` below the bottom of the status bar. Single-line bars stay `64 dp` (`topAppBarHeight`, giving `(64 - 28) / 2 = 18 dp`). Two-line bars (`subtitle` shown and not in selection mode) are `80 dp` (`spacing.space80`) tall (`18 dp` above title, `28 dp` title + `16 dp` subtitle, `18 dp` below) with right-side actions vertically centered.


