Static edge-to-edge soft top wash background wrapper for entry screens (`app/src/components/layout/GradientBackground.tsx`).

```jsx
<GradientBackground testID="first-run-screen">
  {children}
</GradientBackground>
```

Renders behind screen content under the status bar using `react-native-svg` `<LinearGradient>` (`x1="0%" y1="0%" x2="0%" y2="100%"`, stops at `0%` `entryWashStart`, `45%` `entryWashEnd`, `100%` `entryWashEnd`), with no animation and `pointerEvents="none"` on the SVG overlay. Sets `<StatusBar style={isDark ? 'light' : 'dark'} />`.

Tokens:
- Light: `--rota-entry-wash-start` `#D2F3FF` (`primary[94]`) to `--rota-entry-wash-end` `#F7FBFC` (`background`), `1.12:1` start-to-end difference. Measured contrast on start tint: `15.31:1` (`onBackground` `#0F172A`), `8.00:1` (`onPrimaryContainer` `#004E5E`).
- Dark: `--rota-entry-wash-start` `#002F39` (`primary[17]`) to `--rota-entry-wash-end` `#111418` (`background`), `1.29:1` start-to-end difference. Measured contrast on start tint: `11.08:1` (`onBackground` `#E1E2E8`), `11.11:1` (`onPrimaryContainer` `#B0ECFF`).

Used today only on the first-run choice screen (`/start`).
