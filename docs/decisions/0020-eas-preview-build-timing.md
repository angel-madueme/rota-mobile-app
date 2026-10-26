# 0020: EAS Preview Build Timing for M0 Follow-ups and Landing Page Fallback

Status: accepted
Date: 2026-10-24

## Problem
The Milestone 0 follow-up items (decision records 0016 and 0017) require re-testing cold-start push delivery (S2) and cold-start deep-link token survival (S3) on a standalone production or preview build APK because the Expo development launcher appeared during development client testing. In addition, the Milestone 1 gate requires testing the visible "Open Rota" fallback button on the permanent landing pages (`/l/*`).

The Milestone gates in PRD Section 18 listed these items as prerequisite checks at the threshold of Milestone 1. However, building an EAS preview APK before any Milestone 1 landing page or backend auth endpoint exists would test only static mock screens and require a second EAS build later.

## Options considered
1. **Immediate EAS Preview Build at M1 start**:
   - Build a preview APK immediately using the Milestone 0 codebase.
   - Retest push and link cold-start behavior against Spike S2 and S3 screens.
   - Requires generating another preview build later to test actual Milestone 1 auth flows.
2. **EAS Preview Build before Phase 9 (Recommended)**:
   - Build backend schemas, crypto helpers, rate limiting, core auth routes, landing pages (`/l/magic`, `/l/reset`), and API link handling first (Phases 1–8).
   - Generate the EAS preview APK immediately before Phase 9 (mobile screens).
   - Retest S2 cold-start push delivery, S3 cold-start token survival, and the "Open Rota" landing page fallback button against real deployed/local endpoints before writing the full client UI screens.
3. **EAS Preview Build at the very end of M1**:
   - Defer all mobile APK testing until after Phase 10.
   - Risks discovering deep link routing regressions late after building all mobile auth screens.

## Decision
Schedule the EAS preview build for the Milestone 0 follow-ups (S2 cold-start push, S3 deep-link token survival, and landing page "Open Rota" fallback button) before Phase 9 (mobile app screens) rather than at the start of M1 or the very end of M1.

## Why
- Validating the landing page's custom-scheme redirect (`rota://`) and fallback button requires the permanent landing page routes (`/l/magic`, `/l/reset`) to be implemented first.
- Generating the preview build before Phase 9 ensures that native deep-link token delivery and push handling are fully proven on a standalone APK before building the final mobile screens and navigation stack on top of them.
- Avoids redundant EAS build runs while satisfying the PRD gate verification requirements ahead of UI delivery.

## Consequences
- Milestone 1 backend phases (schema, token/crypto helpers, rate limiting, auth routes, and landing pages) proceed first.
- The owner builds an EAS preview APK before starting Phase 9 to execute the M0 follow-up tests and verify the landing page fallback button.
