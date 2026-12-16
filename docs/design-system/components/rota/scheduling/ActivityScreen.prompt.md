# Activity screen and rows

Built screen: `app/src/app/home/activity.tsx`. Row: `app/src/components/rota/scheduling/ActivityRow.tsx`. Copy: `app/src/lib/activityText.ts`.

## Navigation and header

Activity is the third tab for every role. The order is Schedule, Team, Activity, Settings (decision 0052). Its icon is file-text. NavigationBar keeps its fixed 64 by 32 dp full-radius pill and fill-only selection, with no tick.

The two-line 80 dp TopAppBar shows the team name above "Activity", with the same spacing as Schedule and a "Switch team" chevron action.

## Row layout

A flat newest-first FlashList has no section headers or nested ScrollView. Each non-tappable row has a default 40 dp initial Avatar for the person who did it. A 12 dp gap separates it from a flexible text column. Rows use 16 dp vertical padding.

The sentence uses bodyLarge and onSurface, wraps up to three lines, and shows stored email snapshots. The time sits below with a 4 dp gap, bodySmall and onSurfaceVariant. It uses the team time zone and Schedule's weekday/date and 24-hour time helpers, for example "Wed, 9 Dec, 15:29". A missing or invalid team zone uses the device zone and the same info Alert as Schedule: "This team has no time zone configured. Showing times in your device time zone ({zone})."

People use the same roster helper as SwapCard. Only a successful roster result may replace a missing email with "Former team member". While the roster is loading or failed, keep the stored email. The Avatar follows the resolved actor label. The row's accessibility label is the full sentence and time. It has no tap action.

The fourteen event types describe shift creation, update, deletion; swap request, acceptance, target decline, approval, rejection, and cancellation; and cover request, offer, approval, decline, and cancellation (`COVER_REQUESTED`, `COVER_OFFERED`, `COVER_APPROVED`, `COVER_DECLINED`, `COVER_CANCELLED`). Cancellation copy distinguishes requester, offerer (`COVER_CANCELLED` `OFFERER`), shift change, shift deletion, and member removal. Cover sentences embed the shift time via `formatActivityShiftWhen` (`"Wed 9 Dec, 09:00 - 17:00"`, weekday, day, month, 24-hour range, no year in the team time zone), while the row's occurred-at time remains on the line below. Missing people use `"a team member"`; missing titles use `"the shift"`; missing cover shift times use `"the scheduled time"`; an unassigned shift uses `"no one"`. A shift update uses the new title only if it is in the stored changes. Unknown types or cancellation causes use `"Something changed in your team."` Invalid timestamps show `"Time unavailable"`. There are no names, `"You"` labels, filters, grouping, search, or mark-all-as-read action.

## Dividers and padding

FlashList 2.3.3 ItemSeparatorComponent renders the existing Divider: a 1 dp outlineVariant line with zero inset. It spans the content width inside the list's 16 dp side padding. It appears between pairs only, never above the first row, below the last row, or in a one-row list.

A non-accessible wrapper hides the divider and descendants from screen readers. The line has no font-dependent height. The list has 32 dp bottom padding within the screen space above the bottom navigation.

## States and paging

- Initial loading: three full-width 72 dp Skeleton blocks, 16 dp padding and gaps.
- Empty: EmptyState with file-text icon, "No activity yet" and "Shifts and swaps will appear here."
- First-page failure: error EmptyState, "Could not load activity", plain helper text and Retry. Too many requests shows "Too many requests. Please wait a moment and try again."
- Next-page loading: a small primary-colored spinner footer. Failure keeps loaded rows and shows a compact Retry error footer.
- End: "You are all caught up".

TanStack Query owns opaque cursor pages of 20, scoped by team. End-reached calls are guarded against duplicate requests and stop when nextCursor is null. Pull-to-refresh starts again at page one. An invalid cursor also resets to page one without an error message. Losing membership uses the shared removed-from-team flow. Team switching never shows the previous team's rows.

Activity has no persisted offline feed or separate offline system (decisions 0046 and 0051). The first-page feed cache remains deferred to Milestone 6.

## Tokens and components

Reuse TopAppBar, Avatar, Divider, Skeleton, EmptyState, Alert and NavigationBar. Row tokens are space4, space12, space16, bodyLarge, bodySmall, onSurface and onSurfaceVariant. List tokens are screenPadding and space32; separators use outlineVariant. No new visual token is needed.
