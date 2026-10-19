# 0008: Grace Period Notification Schedule
Status: accepted
Date: 2026-10-18

## Problem
PRD section 9.8 specified Owner notifications "at the failure, 1 day later, and on the last day of grace", creating ambiguity whether the last notification fires at 48h or 72h.

## Options considered
1. Schedule notifications at 0, 24, and 72 hours.
2. Schedule notifications at 0, 24, and 48 hours (day 0, day 1, day 2).

## Choice
Notifications are dispatched at offsets of 0, 1 and 2 days after the first failure; day 2 (48 hours) represents the start of the third and final day of the 3-day grace window.

## Why
Notifying at day 2 gives the Owner a full 24 hours of advance warning before grace expires and restricted mode takes effect.

## Consequences
Helper scheduling logic aligns with 0, 1, and 2 day offsets.
