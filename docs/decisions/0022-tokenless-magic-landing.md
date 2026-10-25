# 0022: Tokenless Magic Landing Route as Sign-In Link
Status: accepted
Date: 2026-10-25

## Problem
FR-AUTH-07 requires that when someone attempts to sign up with an email that already has an account, the server sends a notice containing a sign-in link. The existing landing route is `/l/magic` (decision 0002), but when sent for an existing account, there is no one-time token. Opening `/l/magic` without a token must not fail or show an invalid token error.

## Options considered
1. Create a dedicated web landing page route `/l/login` or `/l/signin`.
2. Allow `/l/magic` opened without a token parameter to redirect the user directly to the app's sign-in screen (`rota://login`) without showing an error.

## Choice
Option 2: `/l/magic` opened without a token parameter opens the app on the sign-in screen and does not show an error.

## Why
Avoids adding extra landing endpoints and web routes (N-16), consistent with decision 0002. Gives existing users an immediate, seamless route into the app from the notice email.

## Consequences
The `/l/magic` landing page (built in Phase 9 per FR-LINK-01) checks if the `token` parameter is missing. If missing, it redirects to the app's sign-in screen without displaying a token error. The landing page remains purely a redirector and never consumes tokens.
