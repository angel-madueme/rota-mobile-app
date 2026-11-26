# 0036: Curated Time Zone List Instead of Intl.supportedValuesOf

Status: accepted  
Date: 2026-11-26  

## Context and Problem
Real-device testing on Android showed that `Intl.supportedValuesOf('timeZone')` is missing on the Android JavaScript engine (Hermes), causing the time zone picker to fall back to an incomplete short list. Furthermore, presenting 400 or more raw technical IANA identifiers (such as `America/Argentina/Buenos_Aires` or `Asia/Calcutta`) is hard for small-business owners to scan and search on a phone.

## Decision
1. **Curated Static List**: The app uses a short, alphabetically sorted curated list of at most 100 city-labelled entries in `app/src/lib/timeZones.ts`, rather than relying on `Intl.supportedValuesOf`.
2. **Canonical IDs at the Server Boundary**: Each entry stores a canonical IANA `id` (for example `Asia/Kolkata`, never `Asia/Calcutta`). The label (for example `"London, United Kingdom"` or `"Lagos, Nigeria (West Africa)"`) is for display only; the app always sends the canonical `id` to the server.
3. **Search Coverage**: Search ignores case and accents, matches word starts across labels, IANA ids, and `keywords`, and supports multi-word queries. Countries without their own dedicated row are discoverable via `keywords` and short regional notes on the entry that shares their clock rules.
4. **Device Zone Fallback**: The user's device time zone from `Intl.DateTimeFormat().resolvedOptions().timeZone` is used as the default (falling back to `UTC` if empty) and is automatically added as an extra selectable entry if it is outside the curated list.

## Why
- Works reliably across all Android JavaScript engines with zero runtime `Intl.supportedValuesOf` dependency.
- Keeps the dropdown fast, readable, and easy to search by city, country, region, or zone abbreviation while remaining capped at 100 entries.
- Preserves full IANA compatibility for any device time zone or pre-existing team time zone.

## Consequences
- Adding or adjusting a time zone is a single entry edit in `app/src/lib/timeZones.ts`.
- The server API contract and Zod validation (`isValidIanaTimeZone` via `Intl.DateTimeFormat`) are unchanged.
- `.agents/rules/design-system.md` section 9 was updated to require the curated list and forbid relying on `Intl.supportedValuesOf`.
