Rota inline alert + M3 Banner for semantic messages.

```jsx
<Alert tone="warning" title="2 shifts overlap">Dev Patel is booked twice on Thu.</Alert>
```

Also exports `Banner({icon, tone, children, actions})`.

`Alert` centers its leading icon, message column, and optional close button (`close`) vertically (`alignItems: 'center'`) for both single-line and multi-line messages, while keeping title and body text left-aligned beside the icon.
