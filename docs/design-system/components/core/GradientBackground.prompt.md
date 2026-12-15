Static edge-to-edge soft top wash background wrapper for entry screens (`app/src/components/layout/GradientBackground.tsx`).

```jsx
<GradientBackground testID="first-run-screen">
  {children}
</GradientBackground>
```

Renders behind screen content under the status bar using `react-native-svg` `<LinearGradient>` (`x1="0%" y1="0%" x2="0%" y2="100%"`, stops at `0%` `entryWashStart`, `45%` `entryWashEnd`, `100%` `entryWashEnd`), with no animation and `pointerEvents="none"` on the SVG overlay. Sets `<StatusBar style={isDark ? 'light' : 'dark'} />`.

Tokens:
- Light: `--rota-entry-wash-start` `#D2F3FF` (`primary[94]`) to `--rota-entry-wash-end` `#F7FBFC` (`background`), `1.12:1` start-to-end difference. Measured contrast on start tint: `15.31:1` (`onBackground` `#0F172A`), `8.00:1` (`onPrimaryContainer` `#004E5E`), `5.54:1` (`textError` `#B02B38`).
- Dark: `--rota-entry-wash-start` `#002F39` (`primary[17]`) to `--rota-entry-wash-end` `#111418` (`background`), `1.29:1` start-to-end difference. Measured contrast on start tint: `11.08:1` (`onBackground` `#E1E2E8`), `11.11:1` (`onPrimaryContainer` `#B0ECFF`), `8.42:1` (`textError` `#FFB3B2`).

Used today on four entry screens only: first-run choice (`/start`), Create team (`/create-team`), Your invites (`/invites`), and the in-app `Splash` (`app/src/components/brand/Splash.tsx`). Controls sitting directly on the light wash use opt-in `onGradient` props (`TextField`, `SelectField`, `EmptyState`) or `onPrimaryContainer` text so labels and descriptions remain at `4.5:1` or better across the wash.
