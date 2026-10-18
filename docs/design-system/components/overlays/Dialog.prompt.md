M3 dialog (basic, confirmation, destructive, full-screen) plus BottomSheet.

```jsx
<Dialog destructive title="Delete this shift?" confirmLabel="Delete shift">Fri 16 Oct, 06:30–14:30 will be removed and Amara Okafor will be notified.</Dialog>
```

Also exports `BottomSheet({open, onClose, title, modal, handle, actions})`. Dialog renders inside the nearest positioned ancestor.
