# 0027: Password Requirements Checklist, Keyboard Handling, and Header Polish
Status: accepted
Date: 2026-11-21

## Problem
Phone testing of Phase 10b identified three usability and visual polish issues on the authentication screens:
1. **Password requirements clarity**: On sign-up and password reset, the app presented a single requirement row ("At least 10 characters (max 128)") without indicating specific character composition rules. Users needed explicit guidance on required character classes.
2. **Keyboard covering fields and action button**: On Android edge-to-edge screens, opening the soft keyboard covered the confirm password input and the "Save new password" submit button on the password reset screen, and the screen could not scroll to reveal them because standard window resize adjustments do not apply under edge-to-edge.
3. **Duplicate headers**: Several screens showed two headers simultaneously. For example, on the password reset screen, the Expo Router stack header ("← Password Reset") was accompanied by a second in-screen row ("← Rota") directly beneath it, presenting redundant back arrows and repeated "Rota" text.

## Options considered
1. **Ad-hoc validation per screen**: Duplicate regexes across sign-up and reset screens, rely on standard `KeyboardAvoidingView`, and leave in-screen top app bars untouched. (Rejected: prone to drift between client and backend, leaves inputs obscured behind Android edge-to-edge keyboards, and leaves confusing duplicate navigation headers).
2. **Third-party keyboard library & native dependencies**: Install libraries like `react-native-keyboard-aware-scroll-view` or `react-native-keyboard-controller`. (Rejected: violates repo rule forbidding unnecessary new native dependencies and preserves pure JS portability).
3. **Shared pure validation function, JS-only KeyboardAwareScreen, and single-header policy**:
   - Create a shared pure function `app/src/lib/passwordRules.ts` with 5 explicit rules using ASCII regexes (avoiding Hermes-incompatible Unicode property escapes).
   - Implement `KeyboardAwareScreen.tsx` using `Keyboard.addListener` (`keyboardDidShow`/`keyboardDidHide`) and `ScrollView` with handled tap persistence to dynamically expand bottom padding and scroll focused inputs above the keyboard.
   - Enforce a strict single-header rule: where the stack header already provides title and back navigation (e.g. `/reset` and `/magic`), remove the in-screen duplicate. Where an in-screen back arrow is needed (e.g. `/signup`, `/check-email`, `/verify-email-needed`), show only the back arrow without "Rota" text. Root screens (e.g. `/login`) have no back control.

## Choice
Option 3: Shared `passwordRules.ts`, `KeyboardAwareScreen.tsx`, and single-header navigation policy.

## Details

### 1. Password Rules (5 Rules)
The 5 password rules are:
1. `"At least 10 characters"` (`password.length >= 10`)
2. `"One uppercase letter"` (`/[A-Z]/`)
3. `"One lowercase letter"` (`/[a-z]/`)
4. `"One number"` (`/[0-9]/`)
5. `"One symbol (like ! ? # $)"` (`/[^A-Za-z0-9\s]/`)

Maximum password length remains 128 characters, with inline error display and no silent truncation.
The rules use plain ASCII character classes to ensure complete compatibility with the Hermes JavaScript engine.
The server will mirror these exact 5 rules in Phase 10b-5; in Phase 10b-4, the server continues enforcing length only.

### 2. Visibility and Interaction Behavior
- **Focus-triggered appearance**: On sign-up and reset confirm screens, the 5-rule checklist is hidden until the user first focuses the password input, or if the field already contains text (e.g., autofilled by a password manager).
- **Layout stability**: Once focused, the checklist remains visible even if the input blurs, preventing jarring layout shifts during form completion.
- **Dynamic rule state**: Each checklist item displays an unchecked circle (`radio_button_unchecked`) when unfulfilled and turns into a green checkmark (`check_circle`) as the rule is satisfied.
- **Submit gating**: The primary submit button remains blocked/disabled until all 5 rules are met (and on reset, passwords match).
- **Login screen exemption**: The login screen (`/login`) does NOT display the checklist and continues accepting any password between 1 and 128 characters, preserving access for existing accounts.

### 3. Keyboard Handling (`KeyboardAwareScreen`)
- Pure JS component wrapping `ScrollView` with `keyboardShouldPersistTaps="handled"`.
- Listens to `keyboardDidShow` and `keyboardDidHide` to obtain the keyboard height from `e.endCoordinates.height`.
- Dynamically increases `paddingBottom` by `keyboardHeight + extraKeyboardMargin` while the keyboard is active, allowing full scrollability down to the submit button.
- Scrolls the currently focused input into view above the keyboard.
- Returns to base padding + safe area bottom inset when the keyboard closes, preserving the resting design.

### 4. Single-Header Navigation Policy
- Exactly one back control per screen.
- In-screen duplicate "Rota" back rows (`arrow + "Rota"`) are removed.
- Screens with active stack headers (`/reset`, `/magic`) remove their in-screen `TopAppBar` completely.
- Screens with in-screen back navigation (`/signup`, `/check-email`, `/verify-email-needed`) render only the back arrow icon without "Rota" text.
- Flow root screens (`/login`, `/home`) have no back arrow.

## Consequences
- Added `app/src/lib/passwordRules.ts` with pure validation logic.
- Added `app/src/components/core/KeyboardAwareScreen.tsx`.
- Updated `app/src/components/inputs/TextField.tsx` to forward `onFocus` and `onBlur`.
- Updated `app/src/components/navigation/TopAppBar.tsx` to omit text container when `title` is not provided.
- Updated `/signup`, `/reset`, `/login`, `/magic`, `/check-email`, `/verify-email-needed`, and `/showcase`.
- Added unit table tests in `app/test/passwordRules.test.ts`.
- Added component tests in `app/test/components.test.tsx` and updated integration tests in `app/test/authScreens.test.tsx`.
