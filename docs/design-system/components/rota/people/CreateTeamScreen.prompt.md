Rota `"Create team"` screen (`app/src/app/create-team.tsx`), opened from the first-run choice screen (`/start`) or any teamless tab empty state.

Layout from top to bottom inside `<GradientBackground>` and `<KeyboardAwareScreen style={{ backgroundColor: 'transparent' }}>`:
1. No `TopAppBar`. `FirstRunHeader` renders:
   - Right-aligned `48 x 48 dp` circular close button (`accessibilityLabel="Close"`, `cardSurface` fill, `1 dp` `outlineVariant` stroke, `onSurface` `close` icon). Returns to the caller (`/start` or `/home/*`); Android hardware back matches.
   - Title `"Create team"` (`headlineLarge`, `onBackground`, aligned at `insets.top + 72 dp`, `16 dp` side margin) and supporting text `"Name your team and set its time zone. Shifts show in this time zone for everyone."` (`bodyLarge`, `onPrimaryContainer`), matching `/start`.
2. Optional inline server/network `Alert` (`tone="error"`).
3. Form fields with opt-in `onGradient` contrast (`onPrimaryContainer` resting labels, helper text, and counters outside the white input box):
   - `"Team name"` `TextField` (`onGradient`, `"2 to 60 characters"` helper).
   - `"Time zone"` searchable `SelectField` (`onGradient`, defaulting to the device time zone).
4. Pinned bottom footer (`KeyboardAwareScreen` `footer`): full-width `size="large"` (`56 dp`) filled `"Create team"` `Button` sitting `max(24 dp, bottomInset + 16 dp)` above the bottom edge when closed and `keyboardHeight + bottomInset + 16 dp` above the soft keyboard when open.
