# 0038: Tabs Appear As Their Features Ship

Status: accepted  
Date: 2026-11-26  

## Context and Problem
PRD Section 14.3 and `.agents/rules/design-system.md` Section 9 state that the app uses four tabs: Schedule, Activity, Team, and Settings (with Billing inside Team for the Owner). However, Rota is built in milestone slices: Milestone 2 delivers Teams, Roles, Invites, and Permissions (Phase 15), whereas Schedule and Activity arrive in Milestone 3 (Shifts, Swaps, Feed).

Shipping disabled or placeholder Schedule and Activity tabs in Milestone 2 would expose dead navigation destinations to users testing the app.

## Decision
1. **Milestone-Driven Navigation Bar**: Tabs appear only as their underlying features ship; no placeholder tabs are rendered.
2. **Milestone 2 Destinations**: In Milestone 2 (Phase 15), the bottom navigation bar shows two tabs only: **Team** and **Settings**.
3. **Milestone 3 Expansion**: **Schedule** and **Activity** are added to the tab bar in Milestone 3 when shift scheduling and the activity feed ship.
4. **Billing Placement Unchanged**: Billing continues to live inside the **Team** tab for the Owner when billing ships in Milestone 5.

## Why
- Prevents dead or empty placeholder screens during Milestone 2 device testing.
- Keeps Expo Router tab destinations strictly backed by real, verified functionality.
- Preserves the final four-tab architecture from PRD Section 14.3 without rework.

## Consequences
- `docs/PRD.md` Section 14.3 and changelog row `1.15`, `.agents/rules/design-system.md` Section 9, and `AGENTS.md` changelog row `2.17` record the phased tab rollout.
- Phase 15 implements `/home` as a tab container with **Team** and **Settings** tabs, landing signed-in users with a team on **Team**.
- `docs/design-system/guidelines/coverage.md` stays untouched by agents; the proposed Navigation bar status note is included in the Phase 15 report for Angel's review.
