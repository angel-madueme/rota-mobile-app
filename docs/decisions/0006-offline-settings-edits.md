# 0006: Offline Settings Edits
Status: accepted
Date: 2026-10-18

## Problem
FR-OFF-01 specified offline mode as read-only, while FR-SET-02 and IQ-06 described settings edits made offline and uploaded on reconnect.

## Options considered
1. Enforce strict read-only offline mode including settings.
2. Permit optimistic offline settings mutations that pause and resume upon reconnect.

## Choice
Offline mode is read-only for schedule, shift, swap, team, and billing operations, but permits optimistic settings edits that pause and sync when reconnected.

## Why
Settings edits do not cause schedule collisions or cross-user race conditions, and last-write-wins per setting is clearly defined by server `updatedAt`.

## Consequences
TanStack Query mutations for settings pause while offline; other mutation triggers remain disabled.
