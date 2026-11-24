# 0034: Relaxed Milestone Exit Notes for Personal Project

Status: accepted  
Date: 2026-11-24  

## Context and Problem
Rota was originally framed with strict, enterprise-style milestone exit gates requiring extensive per-requirement evidence matrices, long evidence write-ups for every Definition of Done item, and planned formal test matrix phases (such as Phase 11).

Rota is now a personal project owned and built by Angel. Heavy documentation ceremony and multi-page per-requirement evidence matrices slow down execution without adding proportional engineering value for a single-developer personal project.

## Decision
1. **Personal Project Framing**: Rota is now officially a personal project.
2. **Exit Notes Replace Evidence Tables**: Per-requirement evidence matrices and long milestone evidence write-ups are no longer required. Each milestone closes with a short, half-page exit note stored in `docs/milestones/` covering three sections:
   - **Done**: what is completed, one line per item.
   - **Deferred to later milestones**: items postponed, citing the specific PRD reference line.
   - **Still open**: known open issues and remaining manual or external verification items.
3. **Engineering Rigor Maintained**: Code quality gates remain strictly required for every phase and milestone:
   - Automated tests (server Vitest/Supertest, app Jest/testing-library) must pass green.
   - TypeScript compilation and typechecking (`tsc --noEmit`).
   - Linting (`eslint`).
   - Git diff inspection and verification of removed/changed lines.
4. **Milestone Progression**: Angel decides when to approve a milestone exit note and say go to begin the next milestone.

## Why
- Eliminates administrative documentation overhead and bureaucratic ceremony that does not improve code quality.
- Focuses effort on working software and verifiable automated tests.
- Keeps clear, transparent visibility over what shipped, what is deferred, and what remains open in a concise, readable format.

## Consequences
- `AGENTS.md` line 639 and `.agents/rules/git-and-workflow.md` line 133 updated to require milestone exit notes rather than per-item evidence matrices.
- The planned formal Phase 11 test matrix is replaced by `docs/milestones/m1-exit-note.md`.
