# 0053: Swap Consent

Status: accepted
Date: 2026-12-10

## Problem

A manager can assign a swapped shift to someone who never agreed. Angel approved target consent before approval.

## Options considered

1. Add a terminal decline status. Rejected: REJECTED already backs the Declined chip.
2. Keep four statuses and add nullable targetAcceptedAt (chosen).

## Choice

This amends 0048 and 0052. Their earlier endpoint and button rules are historical. The current API has seven swap endpoints: request, list, accept, decline, approve, reject and cancel. It extends 0047 and 0050 to nine event types. Decision 0049's cleanup still cancels all PENDING swaps, accepted or not.

Only the target may Accept or Decline in any role. Other team members receive 403 FORBIDDEN (signed in but not allowed); non-members and cross-team ids receive 404 NOT_FOUND (does not exist or you cannot see it). Requester-cancel visibility stays unchanged.

First Accept keeps PENDING, sets targetAcceptedAt using the injected clock, increments version and writes one SWAP_ACCEPTED event atomically. Repeat Accept on accepted PENDING returns success without a write or event. Resolved swaps return 409 ALREADY_RESOLVED (already decided). First Accept re-checks overlap; Approve checks it again.

Decline before acceptance sets REJECTED, resolvedAt and resolvedByUserId, writes SWAP_DECLINED and leaves the shift unchanged. Decline after acceptance returns 409 ALREADY_RESOLVED (already decided); ask the requester to cancel. Manager Reject and requester Cancel remain allowed while PENDING before and after acceptance. Approve before acceptance returns 409 SWAP_NOT_ACCEPTED (the target has not accepted yet).

Preserve lock order: shift rows FOR UPDATE, target advisory lock when needed, then swap row and conditional version update. Shift time/assignee edits, deletion and member removal cancel accepted PENDING requests too. Title/note-only edits keep acceptance.

Migration 20261210120000_swap_consent adds only nullable target_accepted_at timestamp(3) to both shards. Existing rows remain null. No global migration, enum or index change. The agent runs it locally only. API targetAcceptedAt is ISO UTC or null.

New events reuse SwapActivityPayload with target actor and email snapshots. App sentences are "<target> accepted the swap request for <title>." and "<target> declined the swap request for <title>." Existing Activity time/roster helpers apply.

## Consent and actions (decision 0053)

For PENDING cards, target identity takes precedence until acceptance:
- Target in any role, not yet accepted: Decline and Accept.
- Owner/Manager target after acceptance: Reject and Approve.
- Uninvolved Owner/Manager: Reject before acceptance, Reject and Approve after.
- Owner/Manager requester: Cancel before acceptance, Cancel and Approve after.
- Staff requester: Cancel only. Other Staff, including an accepted target: no actions.
- Resolved swaps: no actions.

Show "Waiting for <email> to accept" before acceptance and "<email> accepted, waiting for approval" after. REJECTED cards show "Declined by <email>", using resolvedByUserId and the roster's Former team member fallback.

Never show three buttons. Two buttons share equal width. Accept or Approve is filled/right; Decline, Reject or Cancel is outlined with existing destructive text. Stack full width with the main action first on label wrap or font scale >= 1.3. Keep the wrap-aware Button mode and busy guard. Actions run directly with no confirmation dialog. A manager says Reject; a target says Decline.


## Consequences

Approval fixtures must accept first. Replace the old button expectations while keeping overlap, permissions, isolation, rollback and races. No push, dependency, cache, cursor or index changes. PRD version becomes 1.20 without expanding its audit statement.
