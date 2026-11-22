# 0029: Server Password Rule Enforcement and Whitespace Rejection

Status: accepted  
Date: 2026-11-21  

## Problem
In Decision 0027, the mobile app introduced a 5-rule password checklist on sign-up and password reset (length 10–128, uppercase, lowercase, number, symbol). However, the server continued to validate length only (10 to 128 characters), creating a validation gap between client and backend. Furthermore:
1. **Client/Server drift**: An API client or compromised request could submit a password that passed server validation but failed the product's defined security criteria.
2. **Whitespace handling**: Passwords containing spaces, tabs, or newlines (either typed intentionally or accidentally) can cause confusing user experience if silently modified or permitted without clear boundaries. Whitespace must never be counted as a symbol.
3. **Consistency across entry points**: Sign-up and password reset confirm must enforce the exact same criteria so users encounter consistent expectations regardless of the flow.

## Options Considered

1. **Client-only enforcement**: Keep server validation at 10–128 characters, letting the mobile app's UI checklist be the sole gate.
   - *Rejected*: Violates core architectural rule N-01 ("Never trust the client"). The server must enforce all business and security rules authoritatively.

2. **Silent whitespace trimming**: Strip leading, trailing, or internal whitespace on the server before hashing.
   - *Rejected*: Silent trimming mutates user input without their knowledge. If a user types spaces in their password on sign-up and they are stripped, their subsequent login attempts with the password they thought they created will fail. Furthermore, trimming can cause edge-case inconsistencies between different client platforms.

3. **Strict 6-rule validation on server and client with inline rejection of whitespace**:
   - The server enforces all 6 rules authoritatively in Zod schemas for `POST /api/v1/auth/signup` and `POST /api/v1/auth/password-reset/confirm`.
   - Any whitespace character (`/\s/`) is rejected with a clear inline message ("Passwords can't contain spaces.") on sign-up and reset.
   - Login (`POST /api/v1/auth/login`) remains strictly 1–128 characters with NO composition rules and NO trimming, preserving access for existing accounts.

## Choice
Option 3: Strict 6-rule validation across server and app, with explicit whitespace rejection and no trimming.

## Details

### 1. The Six Password Rules
A valid password on sign-up and password reset confirm must satisfy:
1. **Length**: At least 10 characters and at most 128 characters.
2. **Uppercase letter**: At least one ASCII character matching `/[A-Z]/`.
3. **Lowercase letter**: At least one ASCII character matching `/[a-z]/`.
4. **Number**: At least one ASCII digit matching `/[0-9]/`.
5. **Symbol**: At least one character matching `/[^A-Za-z0-9\s]/` (any non-alphanumeric, non-whitespace character). Whitespace never counts as a symbol.
6. **No whitespace anywhere**: The password must not match `/\s/` (space, tab, newline, non-breaking space). Whitespace is never silently trimmed or stripped.

### 2. Backward Compatibility for Existing Accounts
The login route (`POST /api/v1/auth/login`) enforces only length (1 to 128 characters) with no composition rules and no trimming. Existing accounts created prior to these rules, or accounts with legacy passwords, continue to log in without disruption. Submitting an incorrect or weak password to `/login` returns generic `401 UNAUTHENTICATED`, never `400 VALIDATION_ERROR`.

### 3. Reset Token Safety
A `400 VALIDATION_ERROR` on `POST /api/v1/auth/password-reset/confirm` (e.g. submitting a password that breaks any rule or contains spaces) does NOT burn or consume the reset token. The token remains valid until consumed by a successful reset or until its 30-minute expiry passes.

### 4. Privacy and Log Redaction
Password validation error messages returned to the client never include the user's password or fragments of it. Pinhole logging and Pino HTTP serializers redact request/response password bodies with `[REDACTED]`.

### 5. UI Presentation on Mobile
- The 5-item checklist (`length`, `uppercase`, `lowercase`, `number`, `symbol`) is displayed below the password input when focused.
- Rule 6 is not shown as a 6th checklist row (which would display as "met" before the user starts typing). Instead, typing any whitespace character immediately displays an inline error message: `"Passwords can't contain spaces."`, and disables form submission until corrected.

## Tradeoff (Honest Assessment)
Modern security guidance (notably NIST SP 800-63B *Digital Identity Guidelines*) generally discourages arbitrary composition rules (such as requiring mixed-case letters, digits, and symbols), favoring length, passphrase support, and checking against lists of compromised passwords. Composition rules can encourage predictable character substitutions (e.g., `@` for `a`) and user friction.

For Rota, the project owner chose explicit composition rules to ensure a baseline standard of password complexity across business team accounts and consistent user feedback across the mobile UI and backend. This decision implements the owner's chosen product requirement while maintaining full consistency between client and server.

## Consequences
- Added `server/src/modules/auth/passwordRules.ts` with `isPasswordValid`, `hasWhitespace`, and `passwordRuleSchema`.
- Updated `server/src/modules/auth/auth.schema.ts` to apply `passwordRuleSchema` on sign-up and reset confirm.
- Added `server/test/helpers/testPasswords.ts` with shared test constant `VALID_TEST_PASSWORD = 'ValidPassword123!'`.
- Added `server/test/password-rules.test.ts` covering the 15-case shared test table, sign-up validation, reset-confirm token safety, and login compatibility.
- Updated `app/src/lib/passwordRules.ts` with `hasWhitespace`, `isPasswordValid` whitespace check, and `PASSWORD_NO_SPACES_ERROR`.
- Updated `app/src/app/signup.tsx` and `app/src/app/reset.tsx` with inline whitespace error handling.
- Added synchronized test cases in `app/test/passwordRules.test.ts` and UI tests in `app/test/authScreens.test.tsx`.
- Updated `docs/API-CONTRACT.md`, `docs/PRD.md`, `docs/PHASE-10-PLAN.md`, and `AGENTS.md`.
