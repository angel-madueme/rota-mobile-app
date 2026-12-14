Persistent non-dismissible modal dialog informing a user they are no longer a member of a team.

```jsx
<RemovedNoticeHost showDialog={showRemovalDialog}>{children}</RemovedNoticeHost>
```

Reads the pending removal notice (`{ removedTeamName, nextTeamName }`) from `useRemovedNoticeStore` and renders `Dialog` with `open`, `dismissible={false}`, `dismissLabel=""`, and a single `"Continue"` confirm button calling `dismissNotice()`. Title: `"You are no longer a member of {team name}"`. Body when another team remains: `"You are now in {next team name}."`; body when zero teams remain: `"You can create a team or join one with an invite."`. Has no auto-dismiss timeout and ignores outside scrim taps and Android hardware back presses until `"Continue"` is tapped (or sign-out clears the store). Mounted above team-switch remount boundaries across `/home` (`_layout.tsx`, `home/_layout.tsx`, tabs) and entry routes (`start.tsx`, `invites.tsx`, `create-team.tsx`), using `RemovedNoticeHostContext` so nested hosts never render a duplicate dialog. Users who lose their last team while inside `/home` remain in `/home` seeing teamless tab empty states alongside this dialog. Tokens: `scrim`, `surfaceContainerHigh`, `dialogRadius`, `dialogPadding`, `typography.headlineSmall`, `onSurface`, `typography.bodyMedium`, `onSurfaceVariant`, `buttonFilledBg`, `buttonFilledLabel`.
