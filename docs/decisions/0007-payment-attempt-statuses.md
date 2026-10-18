# 0007: Payment Attempt Status Lifecycle
Status: accepted
Date: 2026-10-18

## Problem
PRD section 10 named `INITIATED` for `payment_attempts.status`, but background jobs and ledger reconciliation require clear lifecycle states.

## Options considered
1. Use only `INITIATED` and boolean flags.
2. Explicit status enum: `INITIATED`, `SUCCEEDED`, `FAILED`, `EXPIRED`.

## Choice
Formally adopt `INITIATED`, `SUCCEEDED`, `FAILED`, `EXPIRED` as the status lifecycle for payment attempts.

## Why
Provides deterministic conditional updates in background jobs and unambiguous polling state for mobile clients.

## Consequences
The partial unique index remains on `INITIATED`; transitions to terminal states release the active attempt lock.
