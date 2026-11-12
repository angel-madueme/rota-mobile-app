# 0024: Form Button Height Exception (56dp)
Status: accepted
Date: 2026-11-11

## Problem
The Rota design system specification defines `--rota-button-height: 40px` (standard button) and `--rota-button-height-cta: 48px` (mobile CTA), while text inputs use `--rota-textfield-height: 56px`.

On primary authentication and form screens (`/login`, `/signup`, `/check-email`, `/verify-email-needed`, `/home`), stacking 48dp or 40dp full-width buttons next to 56dp input fields causes an inconsistent vertical rhythm, smaller touch targets relative to the input boxes, and visual height mismatch between filled and outlined actions.

## Options considered
1. **Status quo**: Keep full-width buttons at 48dp (`buttonHeightCta`) and outlined secondary buttons at 40dp (`buttonHeight`).
2. **Increase filled buttons only**: Change only primary filled CTA buttons to 56dp, leaving secondary/outlined buttons at 40dp or 48dp.
3. **Formal form exception (56dp)**: Define `--rota-button-height-form: var(--rota-textfield-height);` in the component design tokens, export `buttonHeightForm: componentTokens.textfieldHeight` (56dp) in the React Native theme, apply it to `size="large"` in `Button.tsx`, and standardize all full-width actions on auth and form screens to `size="large"`. Ensure outlined buttons use `borderWidth: 1` inside the exact same container height so filled and outlined are visibly and structurally identical in height.

## Choice
Option 3: Formal form button height exception (`--rota-button-height-form: var(--rota-textfield-height);`).

## Why
1. **Vertical Rhythm**: 56dp full-width buttons establish a unified 56dp vertical rhythm alongside `TextField` inputs on form and auth screens.
2. **Touch Target Ergonomics**: Matches thumb reachability during keyboard entry and submission.
3. **Visual Parity**: Ensures outlined buttons, tonal buttons, and primary filled buttons share the exact same 56dp outer container box.
4. **Scope Isolation**: Inline and toolbar buttons remain at the standard 40dp height (`size="medium"`) or 36dp (`size="small"`), preserving dense layout utility where needed.

## Consequences
- Added token `--rota-button-height-form: var(--rota-textfield-height);` to `docs/design-system/tokens/components.css`.
- Added `buttonHeightForm: componentTokens.textfieldHeight` to `app/src/theme/components.ts`.
- Updated `app/src/components/actions/Button.tsx` so `size="large"` uses `buttonHeightForm` (56dp) with uniform 1px border geometry.
- All full-width actions on `/login`, `/signup`, `/check-email`, `/verify-email-needed`, and `/home` specify `size="large"`.
- Documented in `.agents/rules/design-system.md` under approved design exceptions.
- Updated `app/src/app/showcase.tsx` to visually display `size="large"` across all variants (`filled`, `tonal`, `outlined`, `elevated`, `text`, `destructive`).
- Unit tests in `theme.test.ts` and `components.test.tsx` verify token parity and 56dp rendered height.
