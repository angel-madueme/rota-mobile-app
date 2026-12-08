Rota status pill, the single source of status label, icon and colour.

```jsx
<StatusBadge status="swap-pending" />
```

When optimistically creating a swap request, pass `label="Swap requested"` with `status="swap-pending"` until the server request settles back to `"Awaiting approval"`. Also exports `STATUS` map. Role and You badge colors: You is cyan (`shiftMineBg` and `shiftMineFg`), Owner is periwinkle (`roleOwnerBg` and `roleOwnerFg`), Manager is soft blue (`roleManagerBg` and `roleManagerFg`, from the manager-container tokens), Staff is grey (`roleStaffBg` and `roleStaffFg`). Success green is reserved for success states.
