---
name: push-notifications
description: Use when building device token registration, the notifications job, quiet hours, notification toggles, Expo push sending and receipts, Android channels, or notification tap routing in Rota.
---

# Skill: Push notifications

| | |
|---|---|
| Rules to read first | `.agents/rules/backend-architecture.md` (jobs, section 8), `.agents/rules/mobile-app.md` (sections 8, 9), `.agents/rules/testing.md` |
| PRD | FR-PUSH-01 to 06, FR-SET-01, FR-SET-05, Q-06, D-14, IQ-08, R-06 |
| Related skills | `deep-links-and-landing-pages` (routes), `webhooks-and-idempotency` (billing events) |
| Blocked by | **SPIKE S2** (a real push on Angel's phone from an EAS development build) |
| Milestone | M0 (spike), M4 |

## The idea (IQ-08)

Push is slow and unreliable. So the request that causes an event never sends it. It **enqueues a job and returns**. The job checks the user's settings, applies quiet hours, sends through Expo, retries with backoff, and removes dead tokens. The **server** enforces toggles and quiet hours. A setting that exists only on the phone counts for nothing.

## Step 0: SPIKE S2 (before any feature)

1. Create an EAS development build for Android. Add Firebase Cloud Messaging credentials to the build as the current Expo docs describe. Do not guess the steps. Follow the pinned SDK's docs.
2. In the app: ask notification permission, create a channel, get the Expo push token, send it to the server.
3. From the server (a script is fine), send one real push to Angel's phone.
4. Test all three states: app closed, in the background, in the foreground.
5. Save the real output and findings in a decision record. If it fails, stop and report (N-18).

Start the first EAS build early (R-02). Expo Go cannot be used for this.

## Step 1: Device registration (FR-PUSH-01)

- `PUT /api/v1/me/devices/:deviceId` with `{ expoPushToken, platform }`. `DELETE /api/v1/me/devices/:deviceId` on logout.
- `devices` is unique on `(userId, deviceId)`. Re-registering the same device **updates** the row (upsert). One user, many devices.
- The `deviceId` is a stable id generated and stored by the app (secure store is fine for this value).
- Validate the token shape on the server (`Expo.isExpoPushToken` from `expo-server-sdk`). Reject anything else with `400`.
- Logout and logout-all remove the device token (see `auth-and-sessions`).
- App order: permission (Android 13 and up asks at runtime), create the three channels, get the token, register it. Re-register at each login and when the token changes.

## Step 2: Who gets what (FR-PUSH-05)

Three groups, each with its own **Android channel** (channel id equals the group name) and its own toggle:

| Group | Sent when | Recipients |
|---|---|---|
| `SHIFT_CHANGES` | A shift is assigned, changed, or removed for you | The assignee. On reassignment, the new assignee gets "assigned" and the previous one gets "removed" |
| `SWAPS` | A swap request is created | Managers and the Owner, and the colleague named as the target |
| | A swap is approved or rejected | The requester |
| `BILLING` | Payment succeeded or failed, grace warnings, restricted access, and a skipped scheduled change (the PRD says the Owner is told, and `BILLING` is the closest group) | **The Owner only** |

Never notify the person who caused the event about their own action.

## Step 3: Enqueue (after the commit)

The service that handled the event enqueues on the `notifications` queue, **after** the database transaction commits. A crash between commit and enqueue can lose a push. That is accepted for push (R-06).

Job data holds ids, not objects: `{ kind, teamId, subjectId, actorId }`. The job reloads fresh data. Use a deterministic job id per event and recipient (for example `notify-<eventId>-<userId>`). Check the pinned BullMQ version for rules about custom ids (colons and integer-like ids may be rejected).

## Step 4: The job (server enforcement, FR-PUSH-05 and 06)

For each recipient:

1. Load the user's settings and devices from the **primary**.
2. **Toggle:** if the group is off, record `SKIPPED` and send nothing.
3. **Urgent?** Q-06: a change to a shift that starts within the next 12 hours. A swap request is not a change to a shift. An **approved swap** is, so it can be urgent. For `BILLING`, only "restricted access" is urgent. Other billing messages are not. Say in your report that this reading of "urgent" is your interpretation.
4. **Quiet hours:** if not urgent and `isQuiet(now, user.timeZone, quiet)`: **delay** the job until `quietEndsAt(...)` (BullMQ `delay`). Record `DELAYED` with `scheduledFor`.
5. When a delayed job runs, **start again from step 1.** The user may have changed settings, or the shift may be gone.
6. **Send** with `expo-server-sdk` to each device token, in chunks. Set `channelId` to the group name, `data: { route }`, and `priority: 'high'` for urgent ones. Use `EXPO_ACCESS_TOKEN` from config.
7. Record `SENT` with `sentAt` and attempts.

`route` is exactly one of `shift/:id`, `swap/:id`, or `billing` (PRD 14.3). Never send anything else.

Quiet hours use the **user's** time zone (D-14: shifts display in the team zone, but quiet hours and notification timing use the user's). The two functions below were run: overnight 22:00 to 06:00 (inside at 23:30 and 05:59, outside at 06:00 and midday), a user in another zone, a time zone with daylight saving (New York, across the 2026-11-01 change, ending at 06:00 local = 11:00 UTC), and a disabled setting. They use `luxon`, which is pre-approved.

```ts
import { DateTime } from 'luxon';

export interface QuietHours { enabled: boolean; start: string; end: string } // "22:00", "06:00", user's local time

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** True when `now` falls inside the user's quiet hours in the user's time zone. Handles overnight ranges. */
export function isQuiet(now: Date, zone: string, q: QuietHours): boolean {
  if (!q.enabled) return false;
  const local = DateTime.fromJSDate(now, { zone });
  const cur = local.hour * 60 + local.minute;
  const s = minutes(q.start), e = minutes(q.end);
  if (s === e) return false;
  return s < e ? cur >= s && cur < e : cur >= s || cur < e; // overnight: 22:00 to 06:00
}

/** The UTC instant when the current quiet period ends. Only call when isQuiet is true. */
export function quietEndsAt(now: Date, zone: string, q: QuietHours): Date {
  const local = DateTime.fromJSDate(now, { zone });
  const [eh, em] = q.end.split(':').map(Number);
  let end = local.set({ hour: eh, minute: em, second: 0, millisecond: 0 });
  if (end <= local) end = end.plus({ days: 1 }); // luxon keeps wall-clock time across DST
  return end.toUTC().toJSDate();
}
```

Notes: an equal start and end is treated as "no quiet hours". Times are `HH:mm` in the user's local time. Do all the arithmetic with `luxon` and IANA zones. Never add 24 hours of milliseconds by hand.

## Step 5: Retries and failures (FR-PUSH-02)

- **5 attempts, exponential backoff starting at 5 seconds.** After the last attempt the job stays in the failed set and `npm run jobs:failed` lists it.
- Log every attempt: `queue`, `jobId`, `attempt`, `result`, `durationMs`, `error`.
- Do not double-send on retry. Check the delivery record before sending. Mark `SENT` as soon as Expo accepts the message.
- `notification_deliveries` holds one row per recipient and event: `userId`, `type`, `status`, `attempts`, `scheduledFor`, `sentAt`.

## Step 6: Invalid tokens and receipts (FR-PUSH-03)

- If a ticket says the device is not registered (`DeviceNotRegistered`), delete that token from `devices` right away.
- A follow-up `maintenance` job fetches **receipts** for earlier tickets (Expo makes them available after a short delay, check the current docs for the recommended wait) and deletes tokens with `DeviceNotRegistered`.
- **PRD gap, ask Angel:** the `notification_deliveries` table has no place for ticket ids. Recommended: add one JSON column for ticket ids through a decision record. Alternative: keep tickets in Redis with a one-hour TTL (simple, but receipts are lost on a restart). Do not add a column without approval (N-16).

## Step 7: The app

- **Channels** created at startup, before the token is requested: `SHIFT_CHANGES`, `SWAPS`, `BILLING`.
- **Foreground behavior:** set a notification handler so a push that arrives while the app is open is shown. Check the pinned SDK's docs for the handler shape.
- **Taps** must open the exact screen in all three states: cold start, background, foreground. Use the hook or listener that gives the last response (for cold start) and the response listener (for the rest). Check the pinned SDK's docs for the exact names. Test all three on the phone.
- **Validate the route** before navigating: it must match `shift/<id>`, `swap/<id>`, or `billing`. Anything else is ignored.
- If the target no longer exists, or the user lost access (the API returns `404`), show the friendly **"No longer available"** screen.
- Disabled types: the app may also offer toggles, but the server decides.
- Settings screen: three toggles, quiet hours with start and end, and the time zone.

## Things that go wrong

| Trap | Fix |
|---|---|
| Sending push inside the request | Enqueue after commit, send in the job |
| Checking the toggle only in the app | The job checks it |
| Checking quiet hours at enqueue time only | Check at send time, and again when a delayed job runs |
| Quiet hours in the server's time zone | The user's IANA zone |
| Overnight range handled as `start < now < end` | The overnight branch in `isQuiet` |
| Adding hours by hand across a daylight saving change | `luxon` |
| Retrying sends a duplicate | Delivery record and `SENT` check |
| Dead tokens kept forever | Delete on `DeviceNotRegistered` and from receipts |
| Billing push to a Manager | Owner only |
| Route from the payload used unvalidated | Match the three allowed patterns |
| Testing push only in Expo Go | Development build on the phone |
| Real Expo in tests | A fake client |

## Tests to write (PRD 8.9 and 17)

- Toggle off: nothing is sent. Toggle on: sent to every device of the user.
- Quiet hours: overnight 22:00 to 06:00, a user in another time zone, a daylight-saving boundary, equal start and end, disabled setting.
- Urgent bypass: a change to a shift starting within 12 hours is sent during quiet hours. A non-urgent one is delayed and then sent once after quiet hours end.
- Settings change while a job is delayed: the new setting is honored.
- `BILLING` goes only to the Owner. `restricted access` bypasses quiet hours.
- Invalid token (`DeviceNotRegistered`) is deleted. Receipts job deletes tokens.
- Retry with backoff up to 5 attempts, then the failed set. No duplicate sends on retry.
- Registration: re-registering the same device updates, not duplicates. Logout removes the token. A bad token shape is rejected.
- Pure-function tests for `isQuiet` and `quietEndsAt` with the injected clock.

## Evidence to put in your report

Real test output. The S2 spike record. On the phone: exact steps and results for tap-from-cold-start, background, and foreground for each of the three routes, and what the "No longer available" screen showed.

## Done when

- A real push reaches Angel's phone from the job, respects each toggle and quiet hours, and opens the exact screen in all three app states.
- Invalid tokens get cleaned up, failed jobs are listed, and nothing is sent from a request.
- Angel can answer IQ-08 and explain why the server, not the phone, applies quiet hours.
