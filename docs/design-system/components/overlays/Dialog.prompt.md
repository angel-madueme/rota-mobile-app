M3 dialog (basic, confirmation, destructive, full-screen) plus BottomSheet.

```jsx
<Dialog destructive title="Delete this shift?" confirmLabel="Delete shift">Friday, 16 October 2026 will be permanently removed.</Dialog>
```

Also exports `BottomSheet({open, onClose, title, modal, handle, actions})`. Dialog renders inside the nearest positioned ancestor. In `BottomSheet`, closed footer bottom padding (and container bottom padding when there is no `actions` footer) is the larger of `24 dp` (`space24`) and the system bottom navigation inset plus `16 dp` (`bottomInset + space16`) so actions clear both 3-button and gesture navigation bars. When the keyboard is open, bottom padding stays `24 dp` above the lifted sheet. Pinned footer actions use `24 dp` horizontal padding and `16 dp` top padding above a `1 dp` `outlineVariant` divider.
