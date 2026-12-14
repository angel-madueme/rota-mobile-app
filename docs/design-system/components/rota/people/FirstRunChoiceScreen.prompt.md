Rota first-run choice screen (`app/src/app/start.tsx`), shown on login, sign-up/verification, and cold launch for verified users with zero memberships.

Layout from top to bottom inside `<GradientBackground>`:
1. Header block: title `"Welcome to Rota"` (`headlineLarge`, `onBackground`) and subtitle `"How would you like to start?"` (`bodyLarge`, `onPrimaryContainer` for >= 4.5:1 contrast on the `primary[94]` / `primary[17]` top wash).
2. Two single-tap option cards (`cardSurface`, `1 dp` `outlineVariant` border, `cardRadius` `16 dp`, `cardPadding` `16 dp`, chevron-right on the right, no radio buttons, no Continue button):
   - `"Create a team"`: left `48 x 48 dp` icon tile (`primaryContainer`, `onPrimaryContainer`, `user-plus`), line `"Plan shifts and invite your staff."`. Opens `/create-team?from=start`.
   - `"Join a team"`: left `48 x 48 dp` icon tile (`secondaryContainer`, `onSecondaryContainer`, `mail`), default line `"Accept an invite and see your shifts."`. When `GET /api/v1/invites/pending` returns active invites, shows `"1 invite waiting for you."` or `"N invites waiting for you."`; falls back silently to the default line on error. Opens `/invites?from=start`.
3. Footer bottom link on plain `entryWashEnd` background: `"Skip for now"` (`labelLarge`, `textPrimaryAccessible`, `minHeight: 48 dp`), sets session-only skip in Zustand and enters `/home`.
