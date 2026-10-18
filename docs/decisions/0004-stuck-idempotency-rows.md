# 0004: Recovery for Stuck Idempotency Rows
Status: accepted
Date: 2026-10-18

## Problem
If a server crashes while processing a payment request, an `idempotency_keys` row can be left stuck indefinitely with `response = null`, causing retry requests to return `409 REQUEST_IN_PROGRESS`.

## Options considered
1. Keep rows permanently locked until manual admin intervention.
2. Treat rows stuck with `response = null` older than 2 minutes as abandoned and allow retry.

## Choice
An idempotency row with `response = null` older than 2 minutes is considered abandoned; the subsequent request with the same key may retry execution.

## Why
Prevents permanent deadlock on client retries following unhandled process crashes.

## Consequences
Idempotency lookup checks timestamp on in-progress rows before returning 409.
