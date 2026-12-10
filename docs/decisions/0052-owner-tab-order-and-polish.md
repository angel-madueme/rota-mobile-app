# 0052: Owner-Approved Tab Order and Phase 25 Polish

Status: accepted
Date: 2026-12-09

Amended by decision 0053: the current swap API has seven endpoints and requires target consent; its button rules replace the earlier swap actions below.

## Context and Problem

The Owner explicitly chooses Schedule, Team, Activity, Settings for every role. The prior order was Schedule, Activity, Team, Settings. Phase 25 also needs separators between Activity rows and swap actions that fit without truncating.

## Options considered

1. Keep the prior tab order. Rejected by the Owner.
2. Change the navigation items and route declarations together (chosen).
3. Draw separators inside activity rows. Rejected because FlashList already supports separators between items.
4. Keep three swap actions on an Owner or Manager's own request. Rejected because the row is cramped and the requester should withdraw their request with Cancel.

## Decision

The final tab order is Schedule, Team, Activity, Settings for Owner, Manager and Staff. This supersedes the tab order in decision 0038 and PRD section 14.3. Decision 0038's phased rollout and Billing placement still apply. Only the single PRD navigation line changes.

Schedule stays the signed-in entry route and fallback selection. NavigationBar uses the shared HOME_TABS items. Route selection stays based on names, with the existing fixed 64 by 32 fill pill and no selection tick.

Activity uses FlashList 2.3.3's ItemSeparatorComponent. Its installed declaration specifies separators only between items, never at the top or bottom. Reuse the existing horizontal Divider: 1 dp, full content width, outlineVariant. A non-accessible wrapper hides the separator and its descendants from screen readers. Row content stays unchanged.

Pending swap cards show at most two actions:
- Owner or Manager viewing another person's request: Reject and Approve.
- Owner or Manager viewing their own request: Cancel and Approve.
- Staff viewing their own request: Cancel.
- Other Staff, including the target: no actions.
- Resolved swaps: no actions.

The role rules above take precedence for an Owner or Manager who is also the target. The Owner explicitly confirmed that this is a role rule, including an Owner or Manager target of another person's request. No server permissions or API rules change.

This replaces the earlier Phase 22 screen behavior that could show Reject, Approve and Cancel together on a manager's own request. Approve stays filled and the secondary action stays outlined with its existing destructive text color. Horizontal actions have equal width, with Approve on the right. Stack full width with Approve first at fontScale >= 1.3, matching the existing shift form's large-text cutoff, or when an actual label wraps. Recheck the fit when the row width changes. An opt-in Button wrapping mode removes the one-line cap and allows height to grow; other callers retain their existing behavior.

## Consequences

No dependency, server change, release config change, or new design token is needed. Design-system files and rules remain untouched under the Owner's scope restriction and await a separate sync.
