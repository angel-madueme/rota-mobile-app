# Component coverage matrix

Legend: **M3** = official Material 3 component · **Ext** = Rota extension · **Pattern** = Android/app pattern. ✅ complete (built, states shown in a card) · 🟡 partial · ⬜ not built yet · ⛔ out of scope (not in Rota's product requirements).

This matrix includes web specimens and app guidance. A web specimen does not mean its feature ships in Android. Milestone 3 app details below were checked against `app/`; legacy kit screens remain reference material.

## Actions
| Component | Type | Variants | States | Visual | Status |
|---|---|---|---|---|---|
| Button | M3 | filled, tonal, elevated, outlined, text; small/medium/large/sheet; leading/trailing icon; destructive; full-width (`16 dp` lone-screen rule) | enabled, hover, focus, pressed, disabled, loading | actions card | ✅ |
| Icon button | M3 | standard, filled, tonal, outlined; toggle | enabled, selected, unselected, disabled, hover/focus/pressed | actions card | ✅ |
| FAB | M3 | small, regular, large, extended; primary/secondary/tertiary/surface | enabled, hover, focus, pressed | actions card | ✅ |
| Segmented button | M3 | single, multi, with icons | selected, unselected, disabled, focus | actions card | ✅ |
| Button group (connected / expressive) | M3 Expressive | - | - | - | ⬜ M3 Expressive; Compose `ButtonGroup` is experimental - flagged, not built |
| Split button | M3 Expressive | - | - | - | ⬜ experimental |

## Inputs & selection
| Component | Type | Variants | States | Visual | Status |
|---|---|---|---|---|---|
| Text field | M3 | outlined, filled; email, password+toggle, phone, numeric, currency (prefix/suffix), multiline, counter, required/optional | default, focused, filled, error, disabled, read-only | inputs card | ✅ |
| Date / time inputs | Pattern | read-only field opening pickers | as text field | kit: Create shift | ✅ |
| Exposed dropdown / autocomplete | M3 | select, searchable | open, closed, selected, no-results | inputs card | ✅ |
| Search bar | M3 | with back, clear | empty, typing | inputs card, Team screen | ✅ |
| Search view (full-screen results) | M3 | - | - | - | 🟡 Team screen filters inline; full-screen search view not built |
| OTP input | Ext | 4-8 digits | default, focused, error, disabled | inputs card | ⛔ out of scope: sign-in uses email links, not codes |
| Checkbox | M3 | single, group, indeterminate parent | checked, unchecked, indeterminate, error, disabled | selection card | ✅ |
| Radio / radio group | M3 | with supporting text | selected, unselected, disabled | selection card | ✅ |
| Switch | M3 | with/without icons, with label | on, off, disabled, pressed | selection card | ✅ |
| Slider | M3 | continuous, discrete (ticks), range | dragging w/ value label, disabled | selection card | ✅ |
| Chips | M3 | assist, filter, input, suggestion; Android filters have full pill radius and outlineVariant stroke when unselected | selected fill only, no tick; disabled | selection card, app filters | Complete |

## Containment & data
| Component | Type | Variants | States | Visual | Status |
|---|---|---|---|---|---|
| Card | M3 | elevated, filled, outlined, interactive, selectable, horizontal/vertical | hover, pressed, selected, dragged, disabled | containment card | ✅ |
| List item | M3 | 1/2/3-line, leading icon/avatar/custom, trailing meta/icon/control, overline | selected, disabled, interactive | containment card | ✅ |
| Divider | M3 | full, inset, middle, vertical; Activity: 1 dp outlineVariant, inside list padding, between rows only | decorative, hidden from screen readers in Activity | containment card, app Activity | Complete |
| Avatar | Ext | Android: derived initials, 24-56 dp, no photo or availability dot; photo variant is web-only | deterministic tonal fill | selection/people cards, app | Complete |
| Stat card | Ext | with delta & trend | - | scheduling card | ⛔ out of scope: no dashboards with stat cards or trends |
| Expandable card / list | Ext | - | - | - | ⬜ |
| Carousel | M3 | - | - | - | ⬜ low Rota need |
| Swipe-to-action list | Pattern | - | - | - | ⬜ |
| Mobile data table, charts, legend | Pattern | - | - | - | ⬜ guidelines pending |
| Pagination / load more, filter & sort sheet | Pattern | Android Activity: cursor paging, pull-to-refresh, guarded next-page fetch, Retry footer and end state; filter chips implemented | next-page failure keeps loaded rows | app Activity, Rota filters | Partial: filter & sort sheet not built |

## Navigation
| Component | Type | Variants | States | Visual | Status |
|---|---|---|---|---|---|
| Top app bar | M3 | small (64 dp single-line, 80 dp two-line with subtitle; 18 dp title top inset), center-aligned, medium, large, contextual selection | default, scrolled | navigation card | ✅ |
| Navigation bar | M3 | Schedule, Team, Activity, Settings; fixed 64 by 32 dp full-radius indicator | active fill only, no tick; inactive, focus | navigation card, app | Complete |
| Navigation rail | M3 | with FAB header | active, inactive | navigation card | ⛔ out of scope: phone only |
| Navigation drawer | M3 | modal, standard | active, inactive | navigation card | ⛔ out of scope: phone only |
| Tabs | M3 | primary, secondary, with count/icon, scrollable | selected, unselected, keyboard | navigation card | ✅ |
| Overflow menu / context menu | M3 | - | - | overlays card, Rota screen | ✅ |

## Overlays
| Component | Type | Variants | States | Visual | Status |
|---|---|---|---|---|---|
| Dialog | M3 | basic, with icon, confirmation, destructive, full-screen | open, dismiss | overlays card, kit | ✅ |
| Bottom sheet | M3 | modal (handle, scrim), standard, action sheet, selection sheet | open, dismiss | overlays card, Shift details | ✅ |
| Menu | M3 | single, multi-select, with icons/dividers/destructive | selected, disabled | overlays card | ✅ |
| Tooltip | M3 | plain, rich with action | shown on hover/focus/long-press | overlays card | ✅ |
| Date picker | M3 | single, range, Monday week start (fixed), shift dots | today, selected, in-range | overlays card | ✅ |
| Time picker | M3 | input mode, 24-hour only | focused | overlays card | 🟡 dial mode not built |
| Side sheet | M3 | - | - | - | ⬜ expanded-window only |

## Feedback
| Component | Type | Variants | States | Visual | Status |
|---|---|---|---|---|---|
| Snackbar | M3 | single-line, two-line, action, close; 12 dp corners, 16 dp margins/bottom | - | feedback card, kit | ✅ |
| Badge | M3 | dot, count, max+ | - | feedback card, nav | ✅ |
| Banner | M3 pattern | icon, tone, 1-2 actions | - | feedback card | ✅ |
| Inline alert | Ext | success, warning, error, info, dismissible, action | - | feedback card | ✅ |
| Linear / circular progress | M3 | determinate, indeterminate | - | feedback card | ✅ |
| Skeleton | Ext | text, avatar, card | static under reduced motion | feedback card, My shifts | ✅ |
| Empty / no results / error / offline state | Ext | neutral, primary, error tones | - | feedback card, kit | ✅ |
| Loading overlay | Pattern | - | - | - | ⬜ |

## Rota product components
| Component | Variants / states | Visual | Status |
|---|---|---|---|
| StatusBadge | 16 statuses (shift, swap, sync, subscription, role incl. Owner), icon-only | scheduling card | ✅ |
| WeekSelector (week header, day selector, today, selected, shift dots) | - | scheduling card, Rota | ✅ |
| TimeRange | sizes, 24-hour | scheduling card | ✅ |
| ShiftCard | assigned (no badge), unassigned (dashed, "Unassigned"), mine ("Your shift"), pendingSwapState ("Swap requested" optimistic -> "Awaiting approval"), note, compact, overnight hints ("Ends next day", "Started previous day") | scheduling card | ✅ |
| ShiftBlock (calendar event) | assigned, unassigned, mine, swap pending, dragged | scheduling card, Rota timeline | ✅ |
| Shift creation / editing controls | New shift / Edit shift full-screen form (`ShiftFormModal`), 60/40 Start/End date-time rows, top server error Alert, pending-swap warning Alert in edit mode, Edit delete Dialog with pending-swap note | kit: Create/Edit shift | ✅ |
| Shift details sheet (`ShiftDetailSheet`) | modal BottomSheet (`24 dp` aligned content, Shift / Assigned to / optional Swap / optional Note card, pending swap badge, Request swap CTA for current assignee on future shifts, Owner/Manager Delete & Edit shift footer) | kit: Shift details | ✅ |
| Request swap sheet (`RequestSwapSheet`) | modal BottomSheet, outlined shift summary card, searchable `"Swap with"` member list (`32 dp` Avatar + email, fill-only selection), empty states, Cancel / Send request footer | kit: Request swap | ✅ |
| Swaps screen (`SwapsScreen`) | pushed `/swaps` route for all roles, `"Swaps"` (Owner/Manager) / `"My requests"` (Staff) header, 4 fill-only filter chips (Pending default, Approved, Declined, Cancelled), pull-to-refresh, 132 dp skeletons, error and 4 empty states | kit: Swaps | ✅ |
| Activity screen and row | initial Avatar, wrapping email sentence, team-zone time below; successful-roster-only "Former team member"; between-row Divider; skeleton, empty, error/Retry, end state | app; [Activity guide](../components/rota/scheduling/ActivityScreen.prompt.md) | Built in Phase 25; no web specimen |
| Schedule legend | - | - | ⬜ |
| Recurrence editor | - | - | ⛔ out of scope: no recurring shifts |
| SwapRequestCard | single shift or "Shift no longer exists", status badge and "Offered to you", Avatar/email rows, requested time; at most two direct actions by role/requester, equal widths, stack with Approve first on wrap or font scale >= 1.3 | people card, app Swaps | Complete |
| EmployeeRow | role badge (Owner, Manager), pending invite | people card, Team | ✅ |
| TeamInviteCard | - | people card | ✅ |
| GradientBackground | Static edge-to-edge soft top wash (`0%` `entryWashStart` to `45%` `entryWashEnd`, SVG LinearGradient) | app `/start`, `/create-team`, `/invites`, `Splash`; [GradientBackground](../components/core/GradientBackground.prompt.md) | ✅ |
| Splash (in-app) | Centered `72 dp` `BrandMark` over `GradientBackground` plus conditional 5s wake `Alert` | [Splash](../components/core/Splash.prompt.md) | ✅ |
| FirstRunChoiceScreen | Welcome fork with Create team, Join team (live count), accessible Skip for now on `GradientBackground` | [FirstRunChoiceScreen](../components/rota/people/FirstRunChoiceScreen.prompt.md) | ✅ |
| CreateTeamScreen | `GradientBackground`, right `48 dp` circular `X`, `FirstRunHeader`, `onGradient` inputs, pinned bottom CTA | [CreateTeamScreen](../components/rota/people/CreateTeamScreen.prompt.md) | ✅ |
| YourInvitesScreen | `GradientBackground`, right `48 dp` circular `X`, pending list, `onGradient` empty/error, white `paste-invite-card` with tonal `"Continue"` | [YourInvitesScreen](../components/rota/people/YourInvitesScreen.prompt.md) | ✅ |
| TeamlessEmptyState | Team (`"No team yet"`), Schedule (`"No schedule yet"`), Activity (`"No activity yet"`) with full-width buttons at `16 dp` margin | [TeamlessEmptyState](../components/rota/people/TeamlessEmptyState.prompt.md) | ✅ |
| Auth screens (`InvalidLink`, `CheckEmail`, `Login`, `SignUp`, `Magic`, `Reset`, `Invite`) | `16 dp` screen margins, `fullWidth` `56 dp` lone CTAs, `EmptyState` `paddingHorizontal: 0` inside auth screens | [AuthScreens](../components/rota/people/AuthScreens.prompt.md) | ✅ |
| Member detail (Owner only) | change role (Manager/Staff), remove with destructive confirmation | kit: Team → member | ✅ |
| PlanCard, SeatUsage | pending payment, active, past-due, restricted, full; plan price + included seats + extra seat price (Owner only) | billing card | ✅ |
| SeatStepper, change quote (ProrationSummary) | add, remove, max 200, disabled on Starter (“Starter is limited to 5 seats.”); quote applies now or at the end of this period; no refunds | billing card, Choose plan | ✅ |
| Billing confirmation dialog (hands off to hosted checkout), payment alert | - | kit, feedback card | ✅ |
| SyncStatus | offline, reconnecting, syncing, synced, failed + retry | sync card | ✅ |
| LastUpdated / cached indicator | - | sync card, My shifts | ✅ |

## Page templates (UI kit `ui_kits/rota-android`)
Current Android navigation: Schedule, Team, Activity, Settings for every role (decision 0052). Billing placement remains Team, Owner only, when billing ships. The kit's legacy route order is reference material.

Web prototype inventory (not the shipped Android feature list): Welcome · Sign up (email + password) · Log in (password, email-me-a-link, forgot password) · Magic link sent (resend) · Magic link landing (signing in, expired or used link) · Forgot password · Reset password · Create team (name, searchable world time zone defaulting to the phone’s) · Accept invite (Manager or Staff, email locked) · Member detail (Owner only: change role, remove with confirmation; pending swaps are cancelled) · Activity prototype (legacy sample events; use the Activity guide for the shipped nine shift/swap types and no persisted offline feed; prototype toggles: loading skeleton, empty, error + retry, offline, end of list “You are all caught up”) · Settings (quiet hours, searchable world time zone, notification types, language, theme, my devices, active team, log out, log out of all devices) · Choose plan and seats (Owner only; Starter $20.00 · 5 seats, Team $50.00 · 15 seats + $3.00/extra, Business $120.00 · 40 seats + $2.00/extra; quote applies now or at period end) · Checkout result (success, failed, still confirming) · Billing history (Owner only) · Restricted team banner (Owner pay action) · No longer available (shift or swap) · Schedule tab (team name + "Schedule" 80 dp header with Swaps button and Switch team chevron, Monday-first week strip with time zone caption, day heading + "My shifts" chip, list + timeline, role filters, empty "No shifts scheduled", offline) · Create shift · Edit shift (with pending-swap warning alert and delete dialog note) · Shift details (pending swap badge, "Swap with <email>" row, Request swap button) · Request swap (sheet with shift summary and searchable teammate list) · Swaps screen (/swaps for Owner, Manager, and Staff with Pending/Approved/Declined/Cancelled fill-only filter chips, legacy action examples; see SwapRequestCard for the shipped app's two-action limit and responsive layout, and 4 empty states) · Staff management (search, no-results, invite) · Billing (Owner only, from Team) · Offline schedule · Light/dark.

Android Activity already has pull-to-refresh. The list below describes generic web templates, not missing Milestone 3 app work.

**Remaining web templates (not yet built):** Onboarding, Search results (full-screen), Filter & sort sheet, Multi-step form, Settings, Profile, Error screen, Confirmation screen, Permission request, Pull-to-refresh, system notification patterns, onboarding indicators.

**Out of scope:** OTP input (sign-in uses email links) · Navigation rail · Navigation drawer · Medium and expanded adaptive layouts (Rota is Android phone only) · Staff availability (My availability screen, availability dots) · Recurring shifts · Home dashboards with stat cards and trends · Hours worked.
