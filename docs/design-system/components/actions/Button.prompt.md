M3 common button (filled · tonal · elevated · outlined · text) for every Rota action.

```jsx
<Button leadingIcon="add">Add shift</Button>
```

Filled = brand #0EACCC + white label (deliberate contrast exception AX-01). `size="large"` = 56 dp for full-screen forms and auth (decision 0024). `size="small"` = 36 dp; `size="medium"` = 40 dp. `destructive` uses error T40. One filled button per screen region.

**Full-width rule for lone screen buttons (Decision 0056):** any lone action button sitting directly on a screen (not inside a card, not inside a bottom sheet, not paired side by side with another button, and excluding plain text-style links) sets `fullWidth` with `16 dp` horizontal screen margin (`theme.spacing.screenPadding`) on each side.

`size="sheet"` is for every Button inside a bottom sheet, including body actions and error Retry buttons. It uses a 48 dp minimum height (`buttonHeightCta`), 24 dp horizontal padding on each side (`buttonPaddingX`, including buttons with icons), `labelLarge` 14/20 sp Semibold, full pill radius (`buttonRadius`), an 18 dp icon (`buttonIconSize`), and an 8 dp icon gap (`buttonIconGap`). Labels wrap without a line cap. The button grows with text using 8 dp vertical padding on each side (`space8`), with no fixed height. Its visible area provides at least a 48 dp touch target.

Sheet footer buttons share the row equally with a 12 dp gap. A lone button fills the row. Two buttons stack full width with the main action first when either label wraps or font scale is 1.3 or larger. `ShiftDetailSheet` footer buttons use `filled` (primary) and `outlined` (secondary, matching Cancel in `RequestSwapSheet`) without tonal purple (`tonal` remains used on the `Your invites` Continue button and developer diagnostic screens). Existing medium and large buttons, the onboarding height override, centred dialogs and pickers, full-screen shift forms (`size="large"` pinned inside `KeyboardAwareScreen` footer with `"Delete shift"` directly under `"Save shift"` in edit mode), and `SwapCard` buttons keep their current sizing.
