# 0005: Refresh Token Lifetime
Status: accepted
Date: 2026-10-18

## Problem
The PRD defined refresh token rotation and family revocation on reuse, but did not specify the token lifetime.

## Options considered
1. Short lifetime (e.g. 7 days).
2. Standard rolling lifetime of 30 days.
3. Long lifetime (90 days).

## Choice
Refresh token lifetime is set to 30 days, recorded in `expiresAt`.

## Why
Provides a balance between user convenience on mobile devices and security. Tokens rotate on every use, and reuse revokes the entire family.

## Consequences
Sessions inactive for 30 consecutive days expire and require re-authentication.
