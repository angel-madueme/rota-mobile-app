# 0003: Store Push Notification Ticket IDs
Status: accepted
Date: 2026-10-18

## Problem
The `notification_deliveries` table lacked a column to store Expo push ticket IDs needed for follow-up receipt inspection.

## Options considered
1. Ephemeral storage of ticket IDs in Redis with 1-hour TTL.
2. Add a JSON column `tickets` to the `notification_deliveries` table.

## Choice
Add a nullable JSON column `tickets` to `notification_deliveries`.

## Why
Redis storage would lose receipts upon server restart or eviction. Storing ticket IDs with delivery records ensures durable, traceable receipt verification.

## Consequences
The maintenance receipt job queries pending ticket IDs directly from `notification_deliveries`.
