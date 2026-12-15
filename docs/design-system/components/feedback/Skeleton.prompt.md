Rota skeleton loader plus EmptyState (empty, no-results, offline, error recovery).

```jsx
<Skeleton height={72} radius={12} />
```

Also exports `EmptyState({icon, title, children, actions, tone, compact, onGradient})`. When `onGradient` is true, the neutral icon circle uses `cardSurface` and description text uses `onPrimaryContainer` for contrast over `GradientBackground`. `actionsRow` spans `width: '100%'`; when `EmptyState` renders a lone screen action directly on a screen (not inside a card or sheet), pass `style={{ paddingHorizontal: 0 }}` inside a `16 dp` `screenPadding` wrapper and `fullWidth` on the `Button` so buttons keep `16 dp` margins on each side (Decision 0056).
