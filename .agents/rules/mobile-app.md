# Rule: Mobile app

| | |
|---|---|
| Version | 1.2 (audited against PRD v1.2 and AGENTS.md v1.4) |
| Applies when | You touch anything in `/app`: screens, navigation, hooks, API client, state, storage, offline, push, deep links, billing screens, settings |
| PRD requirements | Section 14, FR-UI-01, FR-STATE-01 to 03, FR-AUTH-02, FR-OFF-01, FR-SWAP-03, FR-SET-01 to 05, FR-FEED-04, FR-PUSH-01, 04, 05, FR-LINK-01, FR-SEC-05 |
| AGENTS.md rules | N-01, N-03, N-06, N-10, N-14, N-15, N-18 |
| Also read | `docs/design-system/` and `.agents/rules/design-system.md` before any screen. Skills: `push-notifications`, `deep-links-and-landing-pages`, `cursor-feed` |

This is Angel's first mobile app. When you use a new concept (secure store, development build, deep link, persister), explain it in two sentences in your report.

---

## 1. Ground rules

- Android only. React Native with Expo, Expo Router, TypeScript. No iOS work, no eject.
- The app **only talks to the backend**. It never calls Flutterwave, Redis, or Postgres.
- Push, deep links, and secure store behavior are tested on the **EAS development build** on Angel's physical Android phone. Expo Go is not used for push.
- Never invent a color, font size, spacing value, radius, or component. If the design system lacks what you need, **stop and ask Angel** (N-15). The design system is `docs/design-system/`, and `.agents/rules/design-system.md` says how to port it to React Native. If it is empty when you start a screen, stop and say so.
- The app hides actions a role cannot use, but hiding is cosmetic. The server is the only enforcement (N-06). Never skip a server error because "the button was hidden".

---

## 2. Where each piece of data lives (FR-STATE-03)

| Data | Where |
|---|---|
| Access, refresh, and pending invite tokens (plus invite preview and auto-accept state) | `expo-secure-store` (the access token may also sit in memory) |
| Server data (shifts, roster, feed, settings, billing) | TanStack Query cache |
| Upcoming shifts for offline | TanStack Query **persisted** cache (async storage persister) |
| Active tab, active team id, form drafts, toasts, hydrated pending invite state | Zustand |

- Server data goes through TanStack Query **only**. No `useEffect` + `fetch` + `useState` for server data. Do not copy server data into Zustand.
- Zustand is the one client-state tool. Do not add another.
- `docs/STATE.md` lists every important piece of data, where it lives, and why. It also states the cache time (`staleTime`, `gcTime`) chosen per query with a reason (FR-STATE-01), the settings conflict rule and its weakness (see section 8), and, if FlatList is used anywhere, a written reason.
- Query keys come from **one key factory** file, scoped by team id where relevant. No string keys scattered around.

---

## 3. Tokens and the API client

- Tokens (access, refresh, and pending invite tokens) only in `expo-secure-store`. A grep of `/app` for `AsyncStorage` must show **no** token reads or writes (FR-AUTH-02, decision record 0040).
- One API client wraps `fetch`. It:
  - uses `EXPO_PUBLIC_API_URL` as the base URL,
  - attaches the access token and the active team id in the path (`/teams/:teamId/...`),
  - parses the envelope (`{ data }` or `{ error: { code, message } }`),
  - exposes the `X-Request-Id` from responses so errors can show it,
  - sets a timeout.
- **Single-flight refresh.** On a `401 UNAUTHENTICATED`, refresh once. While a refresh is running, every other request waits for the same promise. After success, retry the original request once. Two parallel refreshes would look like token reuse and log the user out.
- If refresh fails, or the server returns `TOKEN_REUSED`: delete both tokens, clear the persisted query cache and in-memory caches, reset state, and go to sign-in. Never loop.
- Logout deletes both tokens and clears the persisted cache. Logout also calls the server so the device's push token is removed. Logout-all does the same and revokes every session.
- A payment-initiating call sends `Idempotency-Key`: a UUID (use `expo-crypto`, pre-approved in AGENTS.md 5.3) generated **per payment attempt** (once per confirm tap flow, reused if the same attempt is retried, new for a new attempt).
- Handle these codes with real UI, not a generic toast: `EMAIL_NOT_VERIFIED`, `SEAT_LIMIT_REACHED`, `SHIFT_OVERLAP`, `ALREADY_RESOLVED`, `PAYMENT_IN_PROGRESS`, `REQUEST_IN_PROGRESS`, `TEAM_RESTRICTED`, `RATE_LIMITED` (show retry time from `Retry-After`), `PLAN_NO_EXTRA_SEATS`, `SEATS_EXCEED_TARGET`.

---

## 4. The four states (FR-UI-01)

Every list and data screen has all of these, built from design system components:

1. **Loading**: skeleton.
2. **Empty**: designed, with a helpful message.
3. **Error**: clear message and a retry button.
4. **Offline**: cached data with "Last updated <time>" and an offline banner.
5. Paginated lists also have an **end of list** state ("You are all caught up").

A blank screen is a bug.

Also needed (PRD 14.1 System group): offline banner, "No longer available" screen, forced-restricted state, error and empty states.

---

## 5. Lists and the feed (FR-FEED-04)

- Use **FlashList** with stable keys.
- Use TanStack Query `useInfiniteQuery`. Guard `fetchNextPage` with `hasNextPage` and `isFetchingNextPage`, so fast scrolling never fires duplicate page requests.
- Pull to refresh on the feed and the calendar.
- The cursor is opaque. The app passes it back unchanged and never decodes it.
- The schedule screen is a **week view with a day strip** and a "My shifts" filter. Requests use `from` and `to` (max 31 days). Staff see their own shifts highlighted.
- Dates and times display in the **team time zone** (D-14). Quiet hours use the user's time zone.

---

## 6. Optimistic updates (FR-SWAP-03, FR-SET-04)

Used for requesting a swap and for settings changes.

1. `onMutate`: cancel related queries, save the previous data, apply the optimistic change.
2. `onError`: restore the previous data and show an error toast.
3. `onSettled`: refetch to reconcile with the server.

Swap request specifics: the shift instantly shows "Swap requested", the button disables, a server failure reverts the label. Tapping fast cannot send two requests (disabled button, and the server's one-pending-per-shift rule).

Never optimistically update anything about money, seats, roles, or payments.

---

## 7. Offline (FR-OFF-01)

- The user's **upcoming shifts, next 30 days**, are persisted on the device and shown offline.
- An offline banner and a "Last updated <time>" label show whenever the data came from the cache.
- Offline shows the **My shifts** view only. The full team schedule needs a connection.
- Offline is **read only** for shifts, swaps, team, and billing. Create, edit, and swap actions are disabled with a clear message. Settings are the one open case (see section 8).
- The persisted cache holds schedule data only. **Never tokens, billing details, or other users' data.** It is cleared on logout and logout-all.
- Restricted teams: Staff and Managers can still view and use the offline cache.
- Use a persister whitelist (`dehydrateOptions.shouldDehydrateQuery`) so only the allowed query keys are persisted.
- Detect connectivity with `@react-native-community/netinfo` (pre-approved in AGENTS.md 5.3) and connect it to TanStack Query's online manager, so queries pause offline and the banner shows.

---

## 8. Settings (FR-SET-01 to 05)

| Setting | Values |
|---|---|
| Quiet hours | start and end (local), on or off |
| Time zone | IANA zone |
| Notification types | `SHIFT_CHANGES`, `SWAPS`, `BILLING`, each on or off |
| Language | `en` only (D-18) |
| Theme | `light`, `dark`, `system` |

- Settings load on login and on each app foreground. A change on device A shows on device B at its next foreground.
- Each setting has its own server `updatedAt`. **The most recently received change wins per setting.** The device clock is never used.
- `STATE.md` documents the weakness: an edit made offline earlier but uploaded later overrides a newer edit from another device (IQ-06).
- **Offline settings edits (decision record 0006):** Settings edits are allowed offline (optimistic, the mutation pauses and resumes when the connection returns), while shift, swap, team, and billing actions stay disabled (FR-OFF-01, FR-SET-02, IQ-06).
- Language shows as a setting that syncs. Only English exists. Do not build a translation system.
- Theme uses the design system's light and dark themes.
- The server enforces notification toggles and quiet hours. The phone's own setting alone never counts (FR-SET-05).

---

## 9. Push notifications (FR-PUSH-01, 04, 05; SPIKE S2)

- After login the app registers its Expo push token with `PUT /api/v1/me/devices/:deviceId` using a stable device id. Re-registering updates the row.
- Logging out calls `DELETE /api/v1/me/devices/:deviceId`.
- Create three **Android notification channels** at startup: `SHIFT_CHANGES`, `SWAPS`, `BILLING`. BILLING pushes go to the Owner only.
- The payload carries a route: `shift/:id`, `swap/:id`, or `billing`. Tapping opens the exact screen when the app is **closed (cold start), in the background, and in the foreground**. Handle all three, and test all three on the phone.
- If the target no longer exists or the user lost access: show the "No longer available" screen.
- **SPIKE S2 must pass** before you build notification features. Android push needs Firebase Cloud Messaging credentials set up for the EAS build. Do not guess the setup. Follow current Expo docs and report what you saw.

---

## 10. Deep links (FR-LINK-01; SPIKE S3)

- URL scheme `rota://`. Routes: `invite`, `magic`, `reset`, `pay-return`, plus notification routes `shift/:id`, `swap/:id`, `billing`.
- Emails contain **HTTPS** links to the API's `/l/*` pages. Those pages open the app. The app handles a link when closed, in the background, and open.
- The app consumes the token with an API call. The landing page never does.
- Invite flow: a new user opens the link, signs up with the email prefilled and **locked** to the invited email, verifies the email, and arrives in the team with the invited role. An existing user logs in and joins. A used, revoked, or expired invite shows a clear error with no data leak.
- Magic link and verification links log the user in. Reset links open the reset screen.
- Treat link parameters as untrusted input. Validate them before use.
- Android App Links are out of scope.

---

## 11. Billing screens (Owner only; FR-BILL-05)

- Plan names, prices, and seats come from `GET /api/v1/billing/plans`. Never hard-code a price.
- Flow: choose target plan and seat limit, call **quote**, show the amount and whether it applies now or at period end, confirm, open the checkout URL in `expo-web-browser`, return through the `pay-return` link, then **poll** the attempt for up to 2 minutes. After that show "Still confirming. We will notify you." The BILLING push confirms later.
- The app never sends an amount and never declares success. It displays the status the server reports.
- Show past-due and restricted banners. A restricted team shows the forced-restricted state: reads work, writes are disabled, the Owner can pay.
- A `PENDING_PAYMENT` team's Owner reaches only the billing screen until the first checkout succeeds.
- Format money with **one helper** from integer cents. Never divide by 100 elsewhere or hold a float.
- Show the scheduled change (if any) with a way to cancel it.

---

## 12. Security and bundle (FR-SEC-05)

- The only `EXPO_PUBLIC_` variables: `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_SENTRY_DSN`. Run a manual search across `app/src` for `EXPO_PUBLIC_` (for example `Get-ChildItem -Path app/src -Recurse -Include *.ts,*.tsx | Select-String "EXPO_PUBLIC_"`) and confirm neither holds a secret and no other `EXPO_PUBLIC_` variable exists (see `docs/SECURITY.md` for the follow-up to automate `audit:public-env`).
- No secrets, keys, or provider URLs in the bundle.
- Sentry for React Native, tagged with release and environment. Scrub tokens and personal data in `beforeSend`. Never log tokens.
- Do not print tokens or full API responses with `console.log` in committed code.

---

## 13. Environment and troubleshooting (Windows)

- Angel develops on Windows with a physical phone. The phone reaches the dev server over the local network. Give exact steps and the `EXPO_PUBLIC_API_URL` to use.
- After changing env, config, or Metro-related files, run `npx expo start --clear` before assuming the code is wrong.
- Build the development build with EAS (`npm run build:dev`). Start the first EAS build early, because credentials and Firebase setup take time (R-02).
- When a native package fails, report the exact error and ask before swapping packages.
- Use PowerShell-friendly commands in anything Angel must copy.

---

## 14. Testing the app

- Unit tests for pure logic: money formatter, cursor passing, query key factory, optimistic update reducers, link parsing, quiet-hours display helpers.
- A written **manual device checklist** (kept in `docs/`) for: cold/background/foreground notification taps, deep links, offline mode, logout clearing the cache, restricted state, payment return. Run it on the phone and record results honestly.
- If you cannot run the app on a device, say "not run on device" and give Angel the exact steps.

---

## 15. Reject if

- [ ] A color, font size, spacing value, radius, or component is hard-coded or invented outside the design system.
- [ ] A token is read or written anywhere except `expo-secure-store`, or `AsyncStorage` holds a token or billing data.
- [ ] Server data is fetched with `useEffect`/`useState`, or copied into Zustand.
- [ ] A query key is a loose string outside the key factory.
- [ ] Refresh is not single-flight, or can loop.
- [ ] Logout does not clear tokens, the persisted cache, and the device push token.
- [ ] Any `EXPO_PUBLIC_` variable besides the two allowed exists.
- [ ] The app sends an amount, decides a payment succeeded, or hard-codes a price.
- [ ] Money is formatted anywhere except the one helper, or a float is held.
- [ ] A list screen lacks loading, empty, error, or end-of-list states, or fast scroll can fire duplicate page requests.
- [ ] The feed uses FlatList without a written reason in `STATE.md`.
- [ ] An optimistic update has no rollback, or touches money, seats, roles, or payments.
- [ ] Offline mode allows writes, shows the full team schedule, or lacks "Last updated".
- [ ] A notification tap is untested in cold start, background, or foreground.
- [ ] A deep link or notification route is used without validation.
- [ ] Times display in the user's or device time zone instead of the team's.
- [ ] A new package was added that is not on the approved list (AGENTS.md 5.3).
- [ ] Push or deep link behavior was "verified" only in Expo Go or only by reading code.
