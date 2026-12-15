M3 text field (outlined · filled) for all Rota form input.

```jsx
<TextField label="Email" type="email" leadingIcon="mail" supportingText="We\u2019ll send your invite here" />
```

56dp high, 16dp padding, 24dp leading icon with 8dp gap, Body Large. `type="password"` adds a visibility toggle. `error` string replaces supporting text. `multiline` grows. Opt-in `onGradient` switches resting outer label, `(optional)`, helper text, and counter color from `onSurfaceVariant` to `onPrimaryContainer` (`8.00:1+` light, `11.11:1+` dark) when placed directly over `GradientBackground` (`SelectField` forwards `onGradient`).
