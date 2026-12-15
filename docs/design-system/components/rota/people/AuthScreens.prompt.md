Rota account and auth screens (`login.tsx`, `signup.tsx`, `check-email.tsx`, `verify-email-needed.tsx`, `magic.tsx`, `reset.tsx`, `invite.tsx`, and shared `InvalidLink.tsx`).

Layout and button width rule (Decision 0056):
- Screens use `16 dp` horizontal padding (`theme.spacing.screenPadding`).
- Lone primary/action buttons sitting directly on the screen (for example `"Log in"`, `"Create account"`, `"Resend link"` on Check your email, and `"Back to sign in"` / `"Continue"` on `InvalidLink`) use `size="large"` (`56 dp`) with `fullWidth` and `16 dp` horizontal margins on each side.
- Screens that render those actions inside `EmptyState` (`check-email.tsx` and `InvalidLink.tsx`) pass `style={{ paddingHorizontal: 0 }}` to `EmptyState` so its built-in `24 dp` horizontal padding does not stack into `40 dp` margins.
- Plain text-style secondary links (`variant="text"`, such as `"Forgot password?"`, `"Back to sign in"` under a primary button, `"Already have an account? Log in"`, and `"Not now"`) remain unchanged.
