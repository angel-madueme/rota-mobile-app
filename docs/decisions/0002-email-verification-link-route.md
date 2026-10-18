# 0002: Email Verification Route
Status: accepted
Date: 2026-10-18

## Problem
FR-AUTH-07 requires emailed verification links with token type `VERIFY_EMAIL`, but section 11 had no route listed to consume verification tokens.

## Options considered
1. Create a dedicated endpoint `POST /auth/verify-email` and landing page `/l/verify`.
2. Reuse existing `/l/magic` landing route and `POST /auth/magic-link/verify` endpoint.

## Choice
Reuse `/l/magic` and `POST /auth/magic-link/verify` for both `MAGIC` and `VERIFY_EMAIL` tokens.

## Why
Avoids adding extra API endpoints and web landing pages (N-16). `POST /auth/magic-link/verify` already sets `emailVerifiedAt` and returns an auth session.

## Consequences
The server inspects token type on verification, marks `emailVerifiedAt`, and logs the user in.
