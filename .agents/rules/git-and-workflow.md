# Rule: Git and workflow

| | |
|---|---|
| Version | 1.0 (audited against PRD v1.1 and AGENTS.md v1.1) |
| Applies when | You create a branch, commit, open a pull request, write a decision record, add a migration, run a spike, or finish a milestone |
| PRD requirements | FR-ENG-02, FR-ENG-03, FR-ENG-04, FR-ENG-05, Section 18 (milestones), D-04 |
| AGENTS.md rules | N-17, N-18, N-19, N-20, and sections 14, 15, 17, 19 |

---

## 1. Branches

- **Never commit to `main`.** Never push to `main`.
- One task, one branch: `type/short-name`, lowercase, hyphens. Types match commits: `feat`, `fix`, `test`, `docs`, `refactor`, `chore`.
  - Examples: `feat/proration-engine`, `fix/feed-cursor-precision`, `docs/security-md`, `chore/m0-spike-s1`.
- Start every branch from an up-to-date `main`.
- Keep branches small. If the file list for a task grows past about 10 files, propose a split.
- Never force-push a shared branch. Never rewrite history Angel has pulled.

---

## 2. Commits (Conventional Commits)

Format: `type(scope): short summary in the imperative`

```
feat(billing): add pure proration function
fix(feed): carry exact timestamp(3) value in the cursor
test(billing): add the 17 reference cases
docs(security): list the eight threats
chore(deps): add helmet
```

- Types: `feat`, `fix`, `test`, `docs`, `refactor`, `chore`. Scope is the module or area.
- One logical change per commit. Tests go with the code they cover, or in a `test:` commit right before or after it.
- The body (optional) says **why**, and mentions the requirement ids (`FR-BILL-03`).
- Never commit: `.env`, keys, tokens, `node_modules`, build outputs, EAS artifacts, large generated files, logs with user data.
- If a secret is ever committed, say so at once. It must be **rotated at the provider**. Deleting the commit is not enough (FR-ENG-02).

---

## 3. Pull requests (FR-ENG-03)

One pull request per feature. **Angel reviews and merges. You never merge.**

PR description template:

```
## What and why
(plain words, 2 to 5 lines)

## Requirements covered
FR-... , D-... (and any open question defaults used)

## Changes
- server: ...
- app: ...
- docs: ...

## How I verified it
(real commands and real results: test counts, curl output, device steps)
- npm run check: <result>

## Screenshots
(for any UI change; say "none, no UI" if none)

## How Angel can check it
1. ...
2. ...

## Deviations from the PRD or AGENTS.md
(none, or list with reasons)

## Questions and risks
```

- Keep the description honest. Failures and "not run" items are listed, not hidden.
- Link the decision record if the PR needs one.
- A PR that changes the PRD, AGENTS.md, a rules file, or a skill is a **proposal**. Angel decides.

---

## 4. Decision records (FR-ENG-03, N-20)

File: `docs/decisions/NNNN-short-title.md` (`0001`, `0002`, ...). Angel approves them. Write one for:

- any change to a locked decision (D-01 to D-20),
- every pinned version (AGENTS.md 5.4),
- each spike result (S1 to S4),
- each non-trivial architecture choice (shard hash function, pool sizes, date library, job library settings, a new package),
- any fallback applied (for example Q-03 or Q-04).

Template:

```
# NNNN: Title
Status: proposed | accepted | superseded by NNNN
Date: YYYY-MM-DD

## Problem
## Options considered
## Choice
## Why
## Consequences
```

Never apply a change to a locked decision before the record is accepted.

---

## 5. Migrations and generated files

- A migration is committed with the code that needs it.
- Never edit an applied migration. Add a new one.
- Destructive migrations need Angel's approval first.
- Generated Prisma clients are not committed unless Angel says so. `db:generate` rebuilds them.

---

## 6. Spikes (N-18)

- A spike lives on its own branch (`chore/m0-spike-s1`). Its code is throwaway.
- It ends with a decision record: what you tried, the **real output**, what it means for the PRD, and the recommendation.
- Do not build on a spike's assumption until Angel accepts the record.
- If a spike fails, stop and report. Do not choose the fallback yourself.

---

## 7. Milestones (PRD section 18)

- Work in order M0 to M7. Do not start a milestone until the previous one meets its Definition of Done and Angel says go.
- Each milestone ends with a short exit note (half a page at most, stored in `docs/milestones/`): what is done, what is deferred to later milestones, and known open issues (decision record 0034).
- Cuts come from the end of M7, never from M0 to M5 (R-07).
- No dates are fixed. Order is fixed.

---

## 8. What you never write for Angel (N-19)

- `docs/LEARNING-LOG.md` entries (FR-ENG-04). After a feature, offer a short prompt list he can answer, and stop there.
- LinkedIn posts (FR-ENG-05).
- The demo script or demo video (FR-DEL-07).
- Do not sign off any of these as done on his behalf.

---

## 9. Report format

At the end of every task, use AGENTS.md section 14.3: **Done**, **Requirements covered**, **Changed files**, **Commands run and results**, **How Angel can verify manually**, **Deviations**, **Questions and risks**. The PR description reuses the same content.

---

## 10. Agent safety and environment constraints

Detailed standing rules live in [AGENTS.md section 15.1](file:///c:/Users/AngelMadueme/Desktop/Rota-mobile-app/AGENTS.md) and [.agents/rules/security.md section 9](file:///c:/Users/AngelMadueme/Desktop/Rota-mobile-app/.agents/rules/security.md):
- **`.env` files:** Never open, view, cat, or print `server/.env` or any other `.env` file. Check whether a variable is set only with a command that outputs "set" or "not set" (`security.md` section 9).
- **System and network configuration:** Never edit system config files, WSL settings, or network settings. If a service is down (e.g. Redis), report it to the owner and stop (`AGENTS.md` section 15.1).
- **Background processes:** Do not leave background tasks or processes running after work ends; cancel anything you started (`AGENTS.md` section 15.1).

---

## 11. Reject if

- [ ] You committed or pushed to `main`, or merged anything.
- [ ] A branch name or commit message breaks the conventions.
- [ ] A commit mixes unrelated changes, or includes `.env`, a key, a token, or build output.
- [ ] Any `.env` file was opened, viewed, or printed.
- [ ] System config files, WSL settings, or network settings were edited.
- [ ] Background tasks or processes were left running after the work ended.
- [ ] A PR has no requirement ids, no real verification output, or hides a failure.
- [ ] A locked decision changed without an accepted decision record.
- [ ] A spike result, pinned version, or fallback has no decision record.
- [ ] An applied migration was edited.
- [ ] A milestone was started before the previous one was signed off.
- [ ] You wrote Angel's learning log, a post, or his demo script.
- [ ] You edited the PRD, AGENTS.md, a rules file, or a skill without approval.
- [ ] You force-pushed a shared branch.
