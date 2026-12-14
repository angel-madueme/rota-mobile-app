M3 dialog (basic, confirmation, destructive, full-screen) plus BottomSheet.

```jsx
<Dialog destructive title="Delete this shift?" confirmLabel="Delete shift">Friday, 16 October 2026 will be permanently removed.</Dialog>
```

Also exports `BottomSheet({open, onClose, title, modal, handle, actions})`. Dialog renders inside the nearest positioned ancestor. In `BottomSheet`, closed footer bottom padding (and container bottom padding when there is no `actions` footer) is the larger of `24 dp` (`space24`) and the system bottom navigation inset plus `16 dp` (`bottomInset + space16`) so actions clear both 3-button and gesture navigation bars. When the keyboard is open, bottom padding stays `24 dp` above the lifted sheet. Pinned footer actions use `24 dp` horizontal padding and `16 dp` top padding above a `1 dp` `outlineVariant` divider.

Every Button inside a bottom sheet uses `size="sheet"`, in both the body and pinned footer. This includes Shift details, Request swap, Send invite, Save changes, Remove from team and the Switch team error Retry. The size has a 48 dp minimum height, 24 dp horizontal padding, 14/20 sp Semibold label, full pill radius, 18 dp icon, 8 dp icon gap and 8 dp vertical padding for growing labels. It uses the existing tokens listed in Button.prompt.md. Labels wrap and buttons grow without a fixed height.

Two footer buttons share the available row width equally with a 12 dp (`space12`) gap. The main action sits on the right. When either label wraps or font scale is 1.3 or larger, stack both buttons full width with the main action on top. A lone button fills the row. The Android app shares this layout through `SheetActions`; it rechecks wrapping when the available width changes. Keep existing footer clearance and keyboard behavior. Centred dialogs, date/time pickers, the full-screen shift form and SwapCard actions keep their existing sizes.
