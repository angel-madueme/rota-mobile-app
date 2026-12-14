Static edge-to-edge soft top wash background wrapper for entry screens (`app/src/components/layout/GradientBackground.tsx`).

```jsx
<GradientBackground testID="first-run-screen">
  {children}
</GradientBackground>
```

Renders behind screen content under the status bar using `react-native-svg` `<LinearGradient>` (`x1="0%" y1="0%" x2="0%" y2="100%"`, stops at `0%` `entryWashStart`, `45%` `entryWashEnd`, `100%` `entryWashEnd`), with no animation and `pointerEvents="none"` on the SVG overlay. Sets `<StatusBar style={isDark ? 'light' : 'dark'} />`.

Tokens:
- Light: `--rota-entry-wash-start` `#F1FBFF` (`primary[98]`) to `--rota-entry-wash-end` `#F7FBFC` (`background`). Measured contrast on start tint: `16.99:1` (`onBackground` `#0F172A`), `4.53:1` (`onSurfaceVariant` `#64748B`).
- Dark: `--rota-entry-wash-start` `#001F27` (`primary[10]`) to `--rota-entry-wash-end` `#111418` (`background`). Measured contrast on start tint: `13.26:1` (`onBackground` `#E1E2E8`), `10.08:1` (`onSurfaceVariant` `#BFC7D5`).

Used today only on the first-run choice screen (`/start`).
