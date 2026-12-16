Rota status pill, the single source of status label, icon and colour.

```jsx
<StatusBadge status="swap-pending" />
```

When optimistically creating a swap request, pass `label="Swap requested"` with `status="swap-pending"` until the server request settles back to `"Awaiting approval"`. Also exports `STATUS` map and `resolveShiftBadges`. Role and You badge colors: You is cyan (`shiftMineBg` and `shiftMineFg`), Owner is periwinkle (`roleOwnerBg` and `roleOwnerFg`), Manager is soft blue (`roleManagerBg` and `roleManagerFg`, from the manager-container tokens), Staff is grey (`roleStaffBg` and `roleStaffFg`). Cover badge aliases (future shifts only, priority `Offer pending > Needs cover > Open`): `"Offer pending"` uses `shiftOfferPendingBg`/`Fg` (`warningContainer`/`onWarningContainer`), `"Needs cover"` uses `shiftNeedsCoverBg`/`Fg` (`infoContainer`/`onInfoContainer`), `"Open"` uses `shiftOpenBg`/`Fg` (`surfaceContainerHigh`/`onSurface`) and replaces `"Unassigned"` on future unassigned shifts (`startsAt > now`), while `"Unassigned"` (`shiftUnassignedBg`/`Fg`) stays on started or past unassigned shifts with light foreground darkened to `neutralVariant[40]` (`#575F6B`, `5.53:1`). Success green is reserved for success states.
