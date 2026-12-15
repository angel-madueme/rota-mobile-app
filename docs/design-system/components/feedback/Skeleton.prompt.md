Rota skeleton loader plus EmptyState (empty, no-results, offline, error recovery).

```jsx
<Skeleton height={72} radius={12} />
```

Also exports `EmptyState({icon, title, children, actions, tone, compact, onGradient})`. When `onGradient` is true, the neutral icon circle uses `cardSurface` and description text uses `onPrimaryContainer` for contrast over `GradientBackground`.
