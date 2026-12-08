M3 navigation bar (compact) and NavigationRail (medium) for 3 to 5 top-level destinations (`80 dp` height, `64x32 dp` active pill indicator in `primaryContainer`).

```jsx
<NavigationBar value="rota" items={[{value:"home",label:"Home",icon:"home"}]} />
```

Android active indicator implementation note (`app/src/components/navigation/NavigationBar.tsx`): keep the indicator wrapper a fixed `64` by `32` container with `shape.full` (`16 dp` or full pill radius), `overflow: 'hidden'`, and `collapsable={false}` (never flattened by React Native), and render the `primaryContainer` fill inside a conditional child `View` (`StyleSheet.absoluteFill`, `collapsable={false}`) only when selected. Toggling `backgroundColor` directly on a single flat `View` caused Android to drop the rounded corners after switching tabs.

Also exports `NavigationRail({items, value, onChange, header})`.
