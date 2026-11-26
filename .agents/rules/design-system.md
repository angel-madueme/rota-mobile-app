# Rule: Design system and UI

| | |
|---|---|
| Version | 1.2 (audited against PRD v1.1, AGENTS.md v1.3, and the design system update of 2026-10-17) |
| Applies when | You build or change any screen, component, theme, font, icon, status display, or user-facing text in `/app` |
| PRD requirements | Section 14 (14.1 screens, 14.2 states), FR-UI-01, FR-SET-01 (theme), FR-OFF-01, FR-BILL-05 |
| AGENTS.md rules | N-15, N-16, section 1.2 (who wins), section 5.3 (dependencies), section 11.3 |
| Also read | `docs/design-system/readme.md`, `docs/design-system/tokens/`, `docs/design-system/guidelines/accessibility.md`, `docs/design-system/guidelines/coverage.md`, `.agents/rules/mobile-app.md` |

---

## 1. What the design system is, and what it is not

- It is Angel's Material Design 3 system for an Android shift app. It was made as **web files**: CSS tokens, React web components, and HTML specimen pages. Rota is **React Native**. So the design system is a **specification to port**, never code to import.
- Never copy, import, or ship: `styles.css`, any `.css`, any `.jsx`, any `*.card.html`, `_preview.js`, `guidelines/*.html`, or `ui_kits/`. No CSS, no HTML, no WebView in the app.
- **Where to look**
  - Values: `tokens/*.css`. If a token and a sentence disagree, the token wins. `guidelines/_palette.json` is out of date, so ignore it.
  - Rules and intent: `readme.md`.
  - One component: its `.prompt.md` and `.d.ts` in `components/`.
  - Looks only: the specimen pages and `ui_kits/rota-android/`.
- `SKILL.md` inside the design system was written for making HTML mockups. Ignore its steps about static HTML. Its "key rules" line still applies, and this file keeps those rules.
- Where the design system says WindowInsets, dp, sp, `aria-*`, or Compose, translate it to React Native using section 3.
- **You never edit `docs/design-system/`.** Angel owns it (AGENTS.md section 6). Propose changes in your report.
- When the design system and the PRD disagree about **behavior, copy, statuses, or scope**, the PRD wins (AGENTS.md section 1.2). Say so in your report. Section 5 and section 6 list the known cases.

---

## 2. Locked brand and the approved exceptions

Six brand colors are locked. Never alter them, and never "fix" one to pass a contrast check.

| Role | Hex |
|---|---|
| Primary (cyan) | `#0EACCC` |
| Secondary | `#6256B8` |
| Success | `#16A36D` |
| Warning | `#E89B20` |
| Error | `#DC4C55` |
| Information | `#376BE6` |

The neutrals (text `#0F172A`, secondary text `#64748B`, border `#E2E8F0`, background `#F7FBFC`, surface `#FFFFFF`) are locked too.

### Approved exceptions (Angel, 2026-10-17)

Angel saw the contrast numbers and chose to keep both. They are decisions, not bugs.

- **AX-01, filled primary button (light mode).** Background `#0EACCC`, label and icon `#FFFFFF` (2.70:1, below WCAG AA). Hover `#009EBC`, pressed `#0090AC`. Dark mode uses `#57D6F7` with a `#003641` label. Do not switch to `--rota-button-filled-bg-accessible`. Do not change the label to a dark color.
- **AX-02, input field borders.** Text fields, select fields, and search bars use `outline-variant` (`#E2E8F0` light, `#404753` dark). In light mode that is about 1.2:1. Focus and error switch to the 2dp accessible primary or error border. Do not darken the resting border.
- **Button height on forms (56dp, decision record 0024).** Full-width buttons on form and auth screens use `size="large"` matching `--rota-button-height-form: var(--rota-textfield-height);` (56dp). Small (36dp) and medium (40dp) stay for inline buttons. Outlined buttons sit in the same 56dp outer container box as filled buttons.

Rules around the exceptions:

- `guidelines/accessibility.md` may still say the accessible button alternative is "awaiting approval". That is decided: AX-01 stays as it is.
- These are the **only** two. Every other accessibility rule (section 8 and `guidelines/accessibility.md`) applies in full.
- Because of AX-02, a field always keeps a **visible label** and helper or error text. Never build a placeholder-only field.
- If you believe an exception causes a real problem on a device, report what you saw under Questions and risks. Do not change it.
- Brand cyan is never used as **text** on a light surface. Text, links, selection, and focus use `--md-sys-color-text-primary-accessible`. The one place cyan sits behind a label is the AX-01 button.

---

## 3. Porting to React Native

### 3.1 Where things live

- Theme: `/app/src/theme/`. Components: `/app/src/components/`, with the same group folders as the design system (`core`, `actions`, `inputs`, `selection`, `containment`, `navigation`, `overlays`, `feedback`, `rota/...`). If the Milestone 0 scaffold already set a different layout, follow it and write it in `docs/STATE.md`.
- Screens import from the theme and from these components. They never hold a color, a font size, a radius, or a spacing number of their own.

### 3.2 The theme task comes first

Before the first real screen (expected in M1), one pull request does only the theme:

- colors for light and dark (semantic roles, status roles, product tokens from `product.css`),
- the 15 type roles, spacing, shape, elevation, motion durations, and the component sizes in `components.css`,
- one `useTheme()` hook that follows the saved `theme` setting (`light`, `dark`, `system`, default `system`; FR-SET-01).

No screens and no components in that pull request. Angel reviews it before any component work. Do not start it until Angel says the design system is approved: the design system's own readme marks it as a review draft.

### 3.3 Components

- Port components in small batches, one pull request each. Each port keeps the **same name, props, and variants** as the `.d.ts`, takes its behavior from the `.prompt.md`, and reads every value from the theme.
- Port a component when the first screen needs it. Do not port everything up front.
  - **Foundation batch:** Icon, Button, IconButton, TextField, Card, ListItem, Avatar, TopAppBar, NavigationBar, StatusBadge, Alert and Banner, Snackbar, Skeleton, EmptyState, LinearProgress and CircularProgress.
  - **When a screen needs them:** SelectField, SearchBar, Switch, Checkbox, Radio, Chip, SegmentedButton, Dialog, BottomSheet, Menu, DatePicker, TimePicker, FAB, Badge, Tabs, WeekSelector, TimeRange, ShiftCard, ShiftBlock, StatCard, SwapRequestCard, EmployeeRow, TeamInviteCard, PlanCard, SeatUsage, SeatStepper, ProrationSummary, SyncStatus, LastUpdated.
- **Not built in this version (N-16):** `OtpInput` (sign-in uses email and password or a magic link, D-08), `NavigationRail`, `NavigationDrawer`, and the medium and expanded layouts (Android phone only), and `Slider` and `Tooltip` unless a PRD screen needs one.
- **Features the design system shows but the PRD does not have (N-16):** staff availability (setting it, the availability dot, hours worked), recurring shifts and the recurrence controls, owner and staff dashboards with stat cards and trends. Build the screens in PRD section 14.1, not everything in the kit.
- Dynamic color stays off.

### 3.4 Keep the theme honest

A unit test reads `docs/design-system/tokens/*.css`, resolves the `var()` references, and fails if any theme value differs. Values that CSS computes (`color-mix`, `rem`) are compared after you compute them, and the theme file has a comment showing how you got the number. The test runs in `npm run check`.

The app's lint also fails on a hex color, an `rgb(` color, or a numeric `fontSize` outside `theme/`. That is how N-15 is enforced, not by reading code.

### 3.5 Web to React Native

| In the design system | In the app |
|---|---|
| `rem` sizes (the comments give sp) | Plain numbers in the theme (57sp is 57). Keep font scaling on. |
| `px` and dp | Plain numbers. One unit is one dp. |
| `box-shadow` levels 0 to 5 | Android `elevation` 0, 1, 3, 6, 8, 12. Shadow color `#0F172A` in light, `#000000` in dark. |
| `color-mix()` (dark hover and pressed) | Precomputed hex values in the theme, with the formula in a comment. |
| Hover | A phone has no hover. Do not build hover states. Pressed and focus matter. |
| State layers (pressed 10%, disabled 12% container and 38% content) | `Pressable` with an overlay in the content color at the token opacity. Filled buttons shift tone using their button tokens instead. |
| Focus ring (3dp `secondary`, 2dp offset) | Show it when the control has focus (keyboard or switch access). |
| `font-variant-numeric: tabular-nums` | `fontVariant: ['tabular-nums']` on times, dates, prices, and counts. |
| `prefers-reduced-motion` | Read the Android setting with `AccessibilityInfo`. When on, durations are 0 and the skeleton is a static block. |
| `aria-hidden`, `aria-label` | `importantForAccessibility="no"` for decoration, `accessibilityLabel` and `accessibilityRole` for controls. |
| `[data-theme]` | `useTheme()` |
| CSS keyframes (spin, shimmer, indeterminate) | React Native's built-in `Animated`. Use Reanimated only if the Expo template already includes it. |
| Easing `cubic-bezier(...)` | `Easing.bezier(...)` with the token values. |
| WindowInsets, edge to edge | Safe-area insets (`react-native-safe-area-context` comes with Expo Router; if it is missing, ask). |

---

## 4. Fonts and icons (they must work offline)

Rota works offline (FR-OFF-01), so nothing visual may load from the internet. The Google CDN import in `tokens/fonts.css` is never used.

**Plus Jakarta Sans**

- A native app cannot load `.woff2`. Bundle **static `.ttf` files** in `/app/assets/fonts/` (the font is open license) and load them with `expo-font` at startup, holding the splash screen until they are ready.
- The tokens define Regular 400, Medium 500, SemiBold 600, and Bold 700. The type scale uses Regular and SemiBold. Bundle the weights the theme uses and name them in the decision record.
- Give each weight its own font family name and map type roles to those names. Do not rely on `fontWeight` with a custom font on Android.
- `expo-font` is pre-approved (AGENTS.md section 5.3). Getting the files from Google Fonts needs no package. Any package such as `@expo-google-fonts/plus-jakarta-sans` needs approval first.

**Lucide Icons (SVG)**

- Material Symbols Outlined font was replaced with Lucide icons (lucide-react-native and react-native-svg; Decision 0025, approved by Angel).
- Dropped the ~10.74 MB MaterialSymbolsOutlined.ttf font asset and static glyphMap.ts.
- All icons render as native SVGs wrapped by the <Icon> component, mapped to semantic names via app/src/components/core/iconMap.ts.
- Uses iconStrokeWidth: 2 (theme component token) for uniform line weight. Legacy Material Symbols names are maintained as aliases in iconMap for backward compatibility.

Documented in decision record docs/decisions/0025-lucide-icons-replacement.md.

---

## 5. Status and role display

One status is one **container color, one icon, and one label**. Color alone never carries meaning.

- Build one `StatusBadge` with one map from a server value to its look. A screen never picks a status color itself. Colors come from `product.css` tokens only.
- Map **PRD values** to the design tokens. Every value now has a token:

| Where | PRD values | Design tokens |
|---|---|---|
| Swap request | `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED` | `swap-pending`, `swap-approved`, `swap-rejected`, `swap-cancelled` |
| Team and subscription | `PENDING_PAYMENT`, `ACTIVE`, `PAST_DUE`, `RESTRICTED` | `subscription-pending-payment`, `subscription-active`, `subscription-past-due`, `subscription-restricted` |
| Shift | assigned to someone else, assigned to me, no assignee, has a pending swap | `shift-assigned`, `shift-mine`, `shift-unassigned`, `swap-pending` |
| Role | Owner, Manager, Staff (PRD section 2) | `role-owner`, `role-manager`, `role-staff` |
| Connection | offline, syncing | `offline`, `syncing` |

- The design system calls a rejected swap "declined". Take the exact label for each status from `StatusBadge.prompt.md`.
- If a status you need has no token, stop and ask. Do not borrow another family, and do not invent one (N-15). Say which screen needs it. Angel adds it to the design system first.
- These no longer exist in the design system, so do not recreate them: shift statuses `confirmed`, `pending`, `conflict`, schedule `draft` and `published` (D-13), swap `expired`, and subscription `expired`. A shift has no status. An overlap is the `SHIFT_OVERLAP` error, shown as an inline alert on the form.
- A shift that has a pending swap is found from the swap request, not from a shift column.

---

## 6. Words and numbers on screen

The design system's content rules apply. In short: sentence case everywhere. Buttons are verb and object ("Add shift", "Approve swap", "Decline request", "Send invites"). Errors say what happened and what to do next. A destructive prompt names the object and what follows. Empty states have a title, one helpful line, and at most two actions. No emoji. Use `·` between metadata and an en dash with no spaces in ranges (06:30–14:30). The app says "you", never "I".

Where the design system's examples conflict with the PRD, **the PRD wins**:

- **Money is USD,** shown from integer cents through the one money helper (`mobile-app.md` section 11). Write `$1.92`. No pound sign and no other currency.
- **No card masks.** Payment happens on the hosted checkout page and the app never sees card details. Do not show "Visa •••• 4417" or similar. The PRD stores only an encrypted card token on the server.
- **No "Publish schedule", "published", or "draft" wording.** A shift is live when created (D-13). Use "Add shift" and "Save shift".
- **Billing copy shows the amount, the reason, and the date,** and the amount is whatever the server quote returned. `ProrationSummary` only displays server numbers. The app never computes a charge (N-01, N-07).
- **Times show in the team time zone** (D-14), formatted with `luxon`.
- **Two defaults the PRD does not set:** the week starts on Monday and times show in 24-hour format. They are not settings (N-16). The design system readme says week start is a user setting and time format follows the locale. Ignore both statements. Mention the two defaults in the first report that uses them.
- **Language is English only** (D-18).

---

## 7. Themes and the four states

- Both themes ship. Every component and screen is checked in light and dark, and the pull request has a screenshot of each.
- The four states from FR-UI-01 (`mobile-app.md` section 4) use these parts:

| State | Built from |
|---|---|
| Loading | `Skeleton` |
| Empty | `EmptyState` |
| Error | `Alert` or `Banner` with a retry button, in copy that says what happened and what to do |
| Offline | the offline banner (`offline` tokens) plus `LastUpdated` |
| End of a paginated list | the PRD text "You are all caught up" |

---

## 8. Accessibility (everything except AX-01 and AX-02)

- Every tappable thing has a **48dp** touch target (`--rota-touch-target`). A 40dp visual control gets extra hit area with `hitSlop`.
- Icon-only controls need an accessible label. Decorative icons are hidden from screen readers.
- Small colored text on a light surface uses the `text-*` tokens (`text-primary-accessible`, `text-error`, `text-success`, `text-warning`, `text-info`), never a raw brand hex.
- Selected states, links, and focus borders use the accessible primary, not the brand cyan.
- Font scaling stays on. At the largest Android font size nothing is clipped.
- Reduced motion is respected (section 3.5).
- Follow `guidelines/accessibility.md` for the rest.
- The manual device checklist in `docs/` (`mobile-app.md` section 14) gets lines for: dark theme, the largest font size, and TalkBack on sign-in and the week view. Record results honestly.

---

## 9. Gaps and changes

- `guidelines/coverage.md` marks each component as built, partial, or not built. If you need one that is partial or not built, or a token that does not exist, **stop and ask** (N-15). Say exactly what is missing and which screen needs it. Do not draw a temporary version.
- The kit does not show every PRD screen. For a PRD screen with no kit page, compose it from the ported components and the readme rules, and put a screenshot in the pull request. Angel approves how it looks before the next screen starts.
- The kit's navigation and sample numbers are illustrative. The app's tabs are Schedule, Activity, Team, and Settings, and Billing sits inside Team for the Owner (PRD section 14.3). Tabs appear as their features ship. In Milestone 2 the tab bar shows Team and Settings. Schedule and Activity are added in Milestone 3 (decision 0038). Plans, prices, seat rules, and quotes come from the server (`mobile-app.md` section 11), never from the kit.
- The Activity feed shows shift, swap, and member events only. Billing is not in it. Billing data lives in the global database and has its own history screen. Every role sees the same feed, because the feed is scoped by team, not by role.
- The team time zone is chosen from the curated list in `app/src/lib/timeZones.ts` (at most 100 city-labelled entries, with canonical IANA ids and country/city keywords), defaulting to the phone's zone (added as an extra entry if outside the curated list). Do not rely on `Intl.supportedValuesOf`, which is missing on the Android JavaScript engine (decision record 0036).
- Do not "improve" the design. Propose it in your report and Angel decides.

---

## 10. Reject if

- [ ] CSS, HTML, JSX, a WebView, or a copy of the design system's web files is in `/app`.
- [ ] A hex color, `rgb(` color, or numeric `fontSize` appears outside `theme/`, or the app's lint does not fail on them.
- [ ] A locked brand hex was changed, AX-01 or AX-02 was "fixed", or a different button or field style was used.
- [ ] A component or token was invented, or a missing status borrowed another family's colors.
- [ ] A status is shown by color alone, or a screen picks status colors instead of using `StatusBadge`.
- [ ] A font or icon loads from the internet, or the fonts are not bundled.
- [ ] A shift status (`confirmed`, `pending`, `conflict`), a draft or published state, or a swap `expired` state exists, or "Publish schedule" wording appears.
- [ ] Money is not USD, a card mask appears, or the app computes a charge.
- [ ] A screen was not checked in both themes, or a list screen lacks designed states.
- [ ] A touch target is under 48dp, an icon-only control has no label, or font scaling is off.
- [ ] `OtpInput`, a navigation rail, a drawer, or an expanded layout was built.
- [ ] A feature the PRD does not have was built because the kit shows it (availability, recurring shifts, dashboards, hours worked).
- [ ] A package was added without approval (fonts, icons, animation).
- [ ] A file in `docs/design-system/` was edited.
- [ ] The theme test is missing or skipped.
