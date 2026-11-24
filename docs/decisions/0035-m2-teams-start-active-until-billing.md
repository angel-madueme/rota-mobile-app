# 0035: Milestone 2 Teams Start ACTIVE Until Billing Exists

Status: accepted  
Date: 2026-11-24  

## Context and Problem
PRD `FR-TEAM-01` and Decision `D-17` specify that all newly created teams start with status `PENDING_PAYMENT`, and that the team status gate middleware blocks all non-billing routes for `PENDING_PAYMENT` teams until their first checkout succeeds.

However, billing is scheduled for Milestone 5 (`FR-BILL-01` through `FR-BILL-08`). In Milestone 2 (Teams, Roles, Invites, and Permissions), no billing routes, plans, or checkout flows exist. If newly created teams started in `PENDING_PAYMENT` and the status gate were enforced immediately, no team could be viewed, managed, or tested in Milestone 2.

## Decision
1. **Initial Status in Milestone 2**: Newly created teams start with status `ACTIVE`.
2. **Single Named Constant**: The initial status is controlled by a single named constant `TEAM_INITIAL_STATUS = 'ACTIVE'` in `server/src/modules/teams/teams.constants.ts`.
3. **Status Gate Deferred to Milestone 5**: The team status gate middleware (blocking write routes for `RESTRICTED` teams and non-billing routes for `PENDING_PAYMENT` teams) will be implemented and activated in Milestone 5 when billing routes exist.
4. **Milestone 5 Gate**: In Milestone 5, `TEAM_INITIAL_STATUS` will be flipped to `PENDING_PAYMENT`, and the team status gate middleware will be mounted in the Express pipeline.

## Why
- Enables building and fully testing Milestone 2 team creation, team context, role-based authorization, roster viewing, and invites without premature dependency on the payment system.
- Confines the status change so Milestone 5 can activate `PENDING_PAYMENT` with one constant plus one migration.

## Consequences
- Local Prisma schema sets `teams.status` default to `ACTIVE`.
- The database default for `teams.status` was also set to `ACTIVE` in the Phase 12 migration (`ALTER TABLE "teams" ALTER COLUMN "status" SET DEFAULT 'ACTIVE'`), so Milestone 5 must flip `TEAM_INITIAL_STATUS` AND add a new migration that resets the schema default.
- `POST /api/v1/teams` creates teams with status `ACTIVE`.
- Milestone Spike Follow-ups and Gates in `docs/PRD.md` updated with an explicit M5 gate item.
