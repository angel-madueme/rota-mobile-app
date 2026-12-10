# Accessibility - Rota

Target: Android accessibility guidance + WCAG 2.2 AA.

## Known exceptions (approved, documented, not compliant)
**AX-01 · White on brand primary `#0EACCC` = 2.70:1.** Applies to filled buttons, filled icon buttons and the extended-FAB-free primary CTA. Fails 1.4.3 (4.5:1) and the large-text threshold (3:1). Retained by brand decision. Mitigations: 14-16sp Semibold label, icon + label, never used for body text. **Approved by Angel.** The accessible alternative token `--rota-button-filled-bg-accessible` (`#00677C`, 6.50:1) is documented but intentionally not used.

**AX-02 · Field borders `#E2E8F0` on white = 1.23:1.** Applies to the borders of all input fields (text fields, dropdowns, search fields), which share the card edge colour. Fails 1.4.11 non-text contrast (3:1) for field boundaries. **Approved.** Mitigations: floating label + placeholder always visible, 2dp primary border on focus, error border + icon + text. The Android app uses `outlineVariant` for unselected filter chips and outlined buttons; other chip types retain `outline`. This records the implemented borders and does not extend the input-field approval above.

## Other pairings that need care
| Pairing | Ratio | Rule |
|---|---|---|
| Brand cyan text on white | 2.70 | Never. Use `text-primary-accessible` (#00677C, 6.50). |
| White on success `#16A36D` | 3.23 | Icons/indicators only. Text uses success-container + on-success-container (8.0). |
| White on warning `#E89B20` | 2.30 | Never. on-warning is `#2A1800` (7.44). |
| White on error `#DC4C55` | 4.03 | Large text only. Destructive buttons use `#B02B38` (6.46). Error text uses `text-error`. |
| `#64748B` on `#F7FBFC` | 4.57 | Passes AA narrowly - keep ≥12sp, don't put on surface-container-high. |

## Milestone 3 app details

- Activity rows announce the full sentence and time and are not tappable. The between-row 1 dp dividers and their descendants are hidden from screen readers.
- Activity sentences wrap up to three lines. Time sits below and rows grow with text size.
- Swap action labels have no one-line cap. Two buttons share equal width until a label wraps or font scale reaches 1.3; then they stack full width with Approve first.
- Filter chips and navigation selection use fill only, with no tick. The navigation indicator stays a fixed 64 by 32 dp full-radius pill.

## Rules
- **Colour independence:** every status = colour + icon + text label (StatusBadge, Alert, ShiftCard rail is supplementary).
- **Touch targets:** ≥48×48dp. IconButton wraps its 40dp container in a 48dp target; chips sit in 48dp rows; checkboxes/radios have 40dp state layers in 48dp.
- **Focus:** 3dp `secondary` ring, 2dp offset, on every interactive element (`:focus-visible`). Tabs, segmented buttons, sliders and day selector support arrow keys.
- **Screen readers:** icon-only controls require `label`; decorative icons `aria-hidden`; day cells announce date, shift count and "today"; ShiftBlock announces role, time and status; progress has `role="progressbar"`; dialogs use `aria-modal`; snackbars/sync use `aria-live="polite"`; errors use `role="alert"`.
- **Error identification:** field turns error colour + trailing error icon + message text replacing helper text; message says how to fix.
- **Font scaling:** all type in rem/sp; layouts wrap (no fixed text heights); list items grow; 200% scale keeps CTAs full-width and stacks dialog actions.
- **Reduced motion:** all `--md-sys-motion-duration-*` → 0ms; shimmer stops.
- **Dark mode:** accent roles at T80 on T6 surfaces; all on-container pairs ≥7:1.
- **Order:** top app bar → content (visual order) → FAB → navigation bar.
