# Rota Design System

Material Design 3 system for **Rota**, an Android shift-scheduling app for small shift-based businesses (cafés, clinics, restaurants, retail). Owners and managers build weekly rotas, assign staff and approve shift swaps. Staff see their shifts, request swaps, get notifications and view synced shifts offline. Billing is a monthly per-seat subscription in USD with prorated adjustments. Payment happens on a hosted checkout page, so the app never shows card details.

**Three roles, one system:** Owner (everything a Manager can do, plus billing; billing is Owner only), Manager (create, assign, approve) and Staff (view, swap). Same components and status language for all three; the Owner and Manager side gets denser screens and more actions.

**No draft state.** A shift is live the moment it is created. Shifts have no status: a shift is assigned, unassigned, mine, or has a pending swap. An overlap is an inline error on the shift form, never a shift status.

**Status: review draft.** Final JSON tokens and code exports are deliberately *not* generated yet (brief §11 and §16). Approve this system first.

## Shipped Milestone 3 app

Every role gets Schedule, Team, Activity, Settings, in that order (decision 0052). Schedule stays the entry tab. The navigation indicator is a fixed 64 by 32 dp full-radius pill, with fill-only selection and no tick.

See [ActivityScreen](components/rota/scheduling/ActivityScreen.prompt.md) and [SwapRequestCard](components/rota/people/SwapRequestCard.prompt.md) for current Android behavior. The web UI kit remains reference material, not a list of shipped app features.

## Sources
- Brief: `uploads/ROTA_Claude_Complete_Design_System_Prompt.md` (the only input; no codebase, Figma or logo supplied).
- References named in the brief: https://m3.material.io/ · https://developer.android.com/develop/ui/compose/designsystems/material3 · https://developer.android.com/develop/ui/compose/components
- Tonal palettes were generated with Google's Material Color Utilities (HCT) from the locked brand hexes.

## Index
- `styles.css` is the entry point. It only `@import`s `tokens/*`.
- `tokens/`:
  - `fonts.css`: Plus Jakarta Sans (self-hosted woff2) and Material Symbols (CDN)
  - `colors.css`: brand refs, 9 tonal palettes, light and dark schemes, state opacities
  - `typography.css`: 15 M3 roles plus `.md-typescale-*` helpers
  - `spacing.css`, `shape.css`, `elevation.css`, `motion.css`
  - `components.css`: component tokens
  - `product.css`: shift, swap, sync, subscription and role tokens
  - `base.css`: resets, icon class, keyframes
- `components/`: React primitives. Each has a `.jsx`, a `.d.ts` and a `.prompt.md`, plus one `*.card.html` per folder.
  - `core/`: Icon, StateLayer (with `useInteraction` and `focusRing`), GradientBackground, Splash
  - `actions/`: Button, IconButton, FAB, SegmentedButton
  - `inputs/`: TextField, SelectField (exposed dropdown and autocomplete), OtpInput, SearchBar
  - `selection/`: Checkbox (also Radio and RadioGroup), Switch, Slider, Chip
  - `containment/`: Card, ListItem (also Divider), Avatar
  - `navigation/`: TopAppBar, NavigationBar (also NavigationRail), Tabs, NavigationDrawer
  - `overlays/`: Dialog (also BottomSheet), Menu (also Tooltip), DatePicker (also TimePicker)
  - `feedback/`: Alert (also Banner), Snackbar, Badge, LinearProgress (also CircularProgress), Skeleton (also EmptyState)
  - `rota/scheduling/`: StatusBadge (`STATUS` map), WeekSelector (also TimeRange), ShiftCard (also ShiftBlock; StatCard is out of scope), ScheduleScreen, SwapsScreen, ActivityScreen (Android app guide), ShiftDetailSheet, ShiftFormModal, RequestSwapSheet
  - `rota/people/`: SwapRequestCard (also EmployeeRow and TeamInviteCard), TeamSwitcherSheet, ManageMemberSheet, RemovedFromTeamDialog, FirstRunChoiceScreen, YourInvitesScreen, CreateTeamScreen, TeamlessEmptyState, AuthScreens
  - `rota/billing/`: PlanCard (also SeatUsage, SeatStepper and ProrationSummary)
  - `rota/sync/`: SyncStatus (also LastUpdated)
  - `_preview.js`: renders cards and kits from source when the compiled bundle isn't present
- `guidelines/`: foundation specimen cards (colours, type, spacing, shape, elevation, motion, accessibility, brand), `accessibility.md`, `coverage.md`, `_palette.json` (full generated tone data)
- `ui_kits/rota-android/`: interactive Android click-through for Manager and Staff, in light/dark and online/offline
- `assets/fonts/`: Plus Jakarta Sans variable woff2 (latin and latin-ext, roman and italic)
- `SKILL.md`: Agent Skill entry point

---

## Locked decisions (never change without approval)
| | Hex | HCT (hue / chroma / tone) |
|---|---|---|
| Primary | `#0EACCC` | 219.4 / 48.1 / T64.9 |
| Secondary | `#6256B8` | 291.4 / 53.3 / T42.3 |
| Success | `#16A36D` | 162.6 / 53.1 / T59.4 |
| Warning | `#E89B20` | 72.1 / 53.3 / T70.0 |
| Error | `#DC4C55` | 18.2 / 69.8 / T53.0 |
| Information | `#376BE6` | 271.8 / 65.2 / T48.3 |

Neutrals: text `#0F172A`, secondary text `#64748B`, border `#E2E8F0`, background `#F7FBFC`, surface `#FFFFFF`. None of the brand hexes sit on a round tone, so the system keeps them as `--rota-brand-*` references and maps M3 roles separately.

**Filled primary button = `#0EACCC` with a `#FFFFFF` label and icon.** This is a deliberate exception (AX-01): 2.70:1, which fails WCAG AA for text. An accessible alternative, `--rota-button-filled-bg-accessible` (primary T40 `#00677C`, 6.50:1), is documented but **not** applied. Hover and focus darken to T60 `#009EBC`; pressed goes to T55 `#0090AC`.

## Content fundamentals
- **Voice:** clear, friendly, direct, human. Write like a capable shift supervisor: no jargon and no cheerleading.
- **Person:** address the user as "you". Rota never says "I". People show as their email with an initial `Avatar` (for example `"From: liam.chen@harbourcafe.com"`). In Activity, show `"Former team member"` only when a successfully loaded roster does not contain the stored email. Keep the email while the roster is loading or failed. Activity uses email snapshots and never labels the viewer as "You".
- **Casing:** sentence case everywhere, including buttons, titles, tabs and menu items. No ALL CAPS except overline labels set in Label Small.
- **Selected options:** selection uses the container fill only, with no check tick (ticks stay only for success and verified badges).
- **Buttons and swap actions:** buttons are verb + object where context needs it ("Add shift", "Request swap", "Send request", "Delete shift"). Pending swap cards follow the consent-first matrix in SwapRequestCard.prompt.md. Targets get Decline/Accept before role actions. Approval waits for acceptance. Keep at most two actions, equal widths and main-action-first wrapping. Never "Submit", "OK" (except in pickers), "Yes" or "Confirm".
- **Errors say what happened and what to do next:** "Enter an end time after 06:30". "Couldn't sync 2 changes. Your edits are saved on this phone. Check your connection and retry." Never "Something went wrong" on its own.
- **Destructive copy names the object and the consequence:** "Delete this shift? Friday, 16 October 2026 will be permanently removed."
- **Empty states:** title (what's missing) + one helpful line + at most 2 actions. "No shifts scheduled. Add a shift for this day to get your team started."
- **Loading:** present participle with an ellipsis, only when the wait is over about 1s: "Saving…", "Sending link…".
- **Notifications:** lead with the person or event, then the detail. "Liam wants to swap Fri, 16 Oct". "New shift: Fri, 16 Oct, 06:30 - 14:30".
- **Billing:** always show the amount, the reason and the date. "You'll pay $1.92 today for the rest of this cycle." Amounts are USD. Never show card numbers or masks; payment happens on the hosted checkout page.
- **Offline:** reassure first, then explain. "You're offline. Showing your schedule from 08:42. Changes will sync when you reconnect."
- **No emoji.** Use the middle dot `·` to separate metadata. Use the ASCII hyphen with spaces (`09:00 - 17:00`) in shift time ranges.
- **Localisation:** Schedule and Activity dates use the shared `shiftTime` helpers backed by Luxon. Currency uses `Intl.NumberFormat`. When a weekday comes before a date, a comma follows the weekday (for example "Mon, 7 Dec 2026", "Monday, 7 December", "Monday, 7 December 2026"). Weeks always start on Monday, and times are always 24-hour (06:30 - 14:30), whatever the locale. Neither is a user setting. The TimePicker uses 24-hour mode only.

## Visual foundations
- **Overall feel:** clean, light and calm. A cool slate neutral base (`#F7FBFC` background, white surfaces) with cyan as the identity colour, used sparingly on primary actions, selected states and today's markers. Secondary violet appears through `secondary-container` on tonal buttons, selected chips and segments. Navigation active indicators (bar, rail, drawer) use `primary-container` with `on-primary-container`.
- **Type:** Plus Jakarta Sans only. Headlines, titles and labels use Semibold 600 (a Rota customisation; M3 uses 400/500). Body text is Regular 400. Times, prices, counts and dates use `font-variant-numeric: tabular-nums`. Sizes come from the M3 scale in rem, so Android font scaling works.
- **Colour use:** large fills only in containers (tone 90-94). Status always uses a *container* background with its *on-container* text, plus an icon and a label. Brand cyan is never used as text on light surfaces; text, focus rings, selection and slider/checkbox fills use `--md-sys-color-text-primary-accessible` (T40 light / T80 dark).
- **Backgrounds:** flat colour by default, plus one approved soft top wash for entry screens (decisions 0054 and 0055: `--rota-entry-wash-start` `#D2F3FF` to `--rota-entry-wash-end` `#F7FBFC` in light mode, `#002F39` to `#111418` in dark mode; used today on the first-run choice screen (`/start`), Create team (`/create-team`), Your invites (`/invites`), and the in-app `Splash` via `GradientBackground`). No textures, patterns or illustrations outside onboarding stages. The Android app uses initial Avatars derived from the displayed email or fallback label, with a deterministic tonal fill. It does not show employee photos or availability dots.
- **Surfaces and depth:** depth comes from tones first. Cards sit as white `surface` on the `background` with a 1dp `outline-variant` edge (the outlined card is the Rota default). Containers step up `surface-container-low`, then container, high and highest. Shadows (slate-tinted, M3 key and ambient pairs) appear only on elevated cards (L1), menus (L2), FABs and dialogs (L3) and dragged items (L4).
- **Corners:** M3 scale. 4dp for menus. Full pill radius for filter chips; 8dp for other chips (16dp with an avatar). 12dp for text fields (Rota; M3 uses 4dp), snackbars (Rota; M3 uses 4dp) and alerts. 16dp for cards (Rota; M3 uses 12dp) and the FAB. 28dp for dialogs, sheets and the date picker. Full for buttons, search, badges and nav indicators.
- **Borders:** 1dp. `outline` (`#7D8491`, 3.76:1) for assist, input and suggestion chips. Android outlined buttons and unselected filter chips use `outlineVariant`. Selected filter chips use `secondaryContainer` fill only, with no stroke or tick. `outline-variant` (`#E2E8F0` light / `#404753` dark) for dividers, card edges **and all input fields** (Rota choice - focus and error states switch to a 2dp accessible-primary / error border). Dashed outline marks unassigned shifts only.
- **States:** M3 state layers in the content colour: hover 8%, focus 10%, pressed 10%, dragged 16%. Filled buttons shift tone instead (T60, then T55) so the brand colour never washes out. Disabled uses on-surface at 12% for the container and 38% for content. The focus ring is 3dp `secondary` with a 2dp offset. Press feedback is a colour change only (no shrink).
- **Motion:** M3 tokens. Standard easing `cubic-bezier(.2,0,0,1)` for state changes (150-200ms). Emphasized-decelerate for sheets and dialogs entering (400-500ms), emphasized-accelerate for exits (200ms). No bounces. `prefers-reduced-motion` sets every duration to 0, and the skeleton shimmer becomes a static block.
- **Transparency and blur:** only the 32% black scrim behind modals. No blur and no glass effects.
- **Layout:** 16dp screen margins (24dp at medium and up). 16dp card padding. 24dp between sections, 16dp between fields, 8-12dp in stacks. 8dp icon-to-text gap. 48dp minimum touch target. Fixed elements are the top app bar, the navigation bar (80dp), the FAB (16dp from the end, above the nav bar) and sticky bottom CTAs (48dp, full width). Edge-to-edge: content draws behind the system bars and is padded by WindowInsets.
- **Adaptive:** Rota is Android phone only. Compact (<600dp) uses the navigation bar and single-pane layout. Medium and expanded layouts (navigation rail, drawer, list-detail panes) are out of scope.
- **Dark mode:** tone 80 accents on tone 6 surfaces (`#111418`), and containers get lighter as they rise. Outlined cards use `--rota-card-surface` `#191C20` so they lift off the background. Filled buttons switch to primary T80 `#57D6F7` with a dark primary T20 label `#003641` (9.7:1); light mode keeps brand cyan + white.

## Iconography
- **Lucide Icons (SVG)** via `lucide-react-native` and `react-native-svg`, wrapped by `<Icon>` (Decision 0025, replacing previous Material Symbols Outlined font). Uses native SVG vector components with tree-shaken imports.
- Sizes: 24dp default, 18dp inside buttons and chips, 16dp inside badges and meta rows, 20dp in sync strips, 36-40dp for empty-state and FAB-large glyphs.
- Outlined means rest. **Filled (`FILL 1`) means selected or active**: nav destinations, toggled icon buttons, status icons inside badges and alerts.
- Weight 400 is the default; check and remove glyphs inside checkboxes use 700. `opsz` follows the rendered size.
- Every icon-only control needs an accessible label (`IconButton` requires `label`). Decorative icons are `aria-hidden`.
- Core glyphs: `calendar_month`, `schedule`, `swap_horiz`, `group`, `person_add`, `notifications`, `location_on`, `payments`, `credit_card`, `cloud_off`, `sync`, `sync_problem`, `cloud_done`, `check_circle`, `warning`, `error`, `info`, `event`, `event_busy`, `repeat`, `badge`, `shield_person`, `chevron-right`.
- No emoji. Use the middle dot for metadata and the ASCII hyphen for ranges.
- **Logo:** none supplied. The name "Rota" is set in Plus Jakarta Sans Bold as a placeholder (see `guidelines/brand-wordmark.html`). Please provide the real mark.

## Token architecture
1. **Primitive:** `--rota-brand-*` (locked hexes), `--rota-ref-{palette}-{tone}` (primary, secondary, tertiary, neutral, neutral-variant, error, success, warning, info × 26 tones), `--rota-space-*`, `--md-sys-shape-corner-*`, `--md-sys-elevation-level*`, `--md-sys-motion-*`, `--md-sys-state-*-opacity`, type values.
2. **Semantic:** `--md-sys-color-*` M3 roles, plus Rota extensions `success|warning|info` with `on-`, `-container` and `on-…-container`, and `text-{error|success|warning|info|primary-accessible}` for small text. These are scoped in `:root` / `[data-theme="dark"]`.
3. **Component:** `--rota-button-*`, `--rota-textfield-*`, `--rota-card-*`, `--rota-chip-*`, `--rota-nav-*`, `--rota-dialog-*`, `--rota-sheet-*`, and so on (`tokens/components.css`).
4. **Product:** `--rota-{shift-assigned|shift-unassigned|shift-mine|swap-pending|swap-approved|swap-rejected|swap-cancelled|offline|syncing|subscription-pending-payment|subscription-active|subscription-past-due|subscription-restricted|role-owner|role-manager|role-staff}-{bg|fg|accent}`.
   - Swaps: pending, approved, rejected, cancelled (by the requester; neutral family).
   - Team and subscription: pending payment (information), active (success), past due (warning), restricted (error).
   - Roles and You pill: You is cyan (`shiftMineBg` and `shiftMineFg`, primary container), Owner is periwinkle (`roleOwnerBg` and `roleOwnerFg`, tertiary container), Manager is soft blue (`roleManagerBg` and `roleManagerFg`, from the manager-container tokens), Staff is grey (`roleStaffBg` and `roleStaffFg`, neutral). Success green (`success-container`) is reserved for success states (`swap-approved`, `subscription-active`).

Components reference only semantic, component or product tokens, never raw hex. Dynamic colour (Android 12+) is **off by default**. If it's offered later, it must be an opt-in user setting that leaves the brand roles and the status families untouched.

## Rota customisations vs. M3 defaults
- Headline, Title and Label weights are 600 (M3: 400/500/500).
- Filled button: brand cyan with a white label (exception AX-01). Hover and pressed states shift tone rather than adding a white overlay.
- Destructive filled button uses error T40 `#B02B38`.
- Text field: the leading icon sits 12dp from the edge with an 8dp gap to the text (M3: 16dp), Body Large text, focus border in the accessible primary.
- Read-only field state (not in M3): `outline-variant` border and a `surface-container-low` fill.
- Card padding is locked at 16dp and corners at 16dp (M3: 12dp). Text field corners are 12dp (M3: 4dp). The outlined card is the default.
- Full-width 48dp CTA button size.
- Selection controls, focus borders and links use primary T40 instead of the brand cyan, to meet 3:1 non-text contrast.
- Extensions (not M3 components): skeleton, inline alert, status badge, and all `rota/*` components.

See `guidelines/accessibility.md` for the audit and `guidelines/coverage.md` for the component coverage matrix.
