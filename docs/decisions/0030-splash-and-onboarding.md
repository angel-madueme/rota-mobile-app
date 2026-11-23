# 0030: Cold Launch Splash Screen and 3-Screen Onboarding Carousel (Designer Version)

Status: accepted  
Date: 2026-11-22 (updated 2026-11-23 for Designer Version)  

## Problem
On cold launch, the application transitioned directly from the native splash screen into an unbranded loading spinner before rendering the authentication screens. First-time users had no visual orientation to Rota's core value proposition (shift creation, notifications, and shift swaps), while return users experienced a brief loading spinner flicker while auth state bootstrapped.
Physical device testing of the initial version revealed visual gaps: empty space above buttons, cards clipped awkwardly before screen edges, small illustrations, and copy on Page 3 that overpromised offline editing (which PRD §8.9 / FR-OFF-01 restricts to read-only).

## Design References
1. **Primary reference (Food delivery 3-screen onboarding & Designer's Version)**:
   - Headline positioned top-left in exactly two tight lines at 34dp bold.
   - Small muted body paragraph beneath the title (16dp).
   - Illustration stage: A large rounded rectangle (28dp radius) with a slightly deeper tint than the page and a faint vector dotted grid pattern inside.
   - Distinct soft background tint per page from design tokens (pale cyan, pale lavender, pale mint), creating a progressive visual rhythm.
   - Top navigation row: 3-segment progress indicator on the left; "Skip" text on the right on Pages 1 and 2 ONLY.
2. **Component References (Mobbin)**:
   - **monday.com**: Product illustrations built from structural mini app mocks (cards, day chips, avatars, clock icons, and gray text bars) rather than stock photography, maintaining visual fidelity across both light and dark themes.
   - **ClickUp & Grok**: Bottom-pinned layout with full-width primary CTA button (48dp height) and quiet secondary text button underneath on the final page.

## Choice
Implement a branded JavaScript splash screen (`Splash` with placeholder `BrandMark`) held for at least 600ms on cold start, followed by an authoritative client gate routing to a 3-screen horizontally paged carousel (`/onboarding`) on first launch, or `/login` once seen.
In this updated Designer Version, the illustration stage fills all remaining vertical space (`flex: 1`), uniformly scaling a 328 x 400 dp reference artboard using a pure `fitScale` utility, and Page 3 introduces Shift Swaps (`SwapIllustration`) in place of the former offline mock.

## Details

### 1. BrandMark and Splash
- `BrandMark.tsx`: Renders a rounded square in `theme.colors.primary` with a bold white "R" in Plus Jakarta Sans (`PlusJakartaSans-Bold`, 700 weight). Sized via a prop (`size`, default 64dp). When the official brand logo is finalized, replacing this one component updates the entire application without hard-coded references elsewhere.
- `Splash.tsx`: Centers `BrandMark` on `theme.colors.background` and retains the existing cold-start server wake notice (`useServerWakeNotice`) if session restore takes longer than 5 seconds.
- Minimum hold duration: Held in `index.tsx` for at least 600ms to eliminate visual flicker between the native splash transition, auth bootstrap, and SecureStore read.

### 2. Native vs. JS Splash Architecture
Changing `app.json` or native splash drawables requires a native Android build (`eas build`), which is restricted. The native splash screen (configured in `app.json` with background `#208AEF` and `splash-icon.png`) hides immediately once bundled fonts are loaded (`fontsLoaded || fontError`), smoothly handing off to the JS `Splash` component in `index.tsx`.

### 3. Copy (Exact)
Deliberate visual line breaks are embedded in headlines; copy comparisons in tests normalize whitespace:
- **Page 1**:
  - Title: `Build the week\nin minutes.`
  - Body: `Create shifts, assign your team and publish the schedule in one place.`
- **Page 2**:
  - Title: `Everyone knows\ntheir shift.`
  - Body: `Staff get a notification the moment a shift is added or changed.`
- **Page 3**:
  - Title: `Swap shifts\nwithout chaos.`
  - Body: `Request a swap with a colleague. Your manager approves it and the schedule updates.`
*Why Page 3 copy changed*: PRD §8.9 (FR-OFF-01) locks offline mode as strictly read-only for shifts and schedules. The initial offline copy ("Your shifts stay available offline and sync as soon as you reconnect") risked overpromising offline mutations. Shift Swaps are defined in PRD §8.6 (FR-SWAP-01 & FR-SWAP-02, planned for M3), matching the onboarding preview of future core product features.

### 4. Typography, Headline Fit Proof & Stage Geometry
- **Headline style**: Set in `app/src/theme/typography.ts` via `onboardingTitle` token:
  - `fontSize`: 34dp
  - `lineHeight`: 40dp (ratio 1.176)
  - `fontWeight`: `'700'` (PlusJakartaSans-Bold)
  - `letterSpacing`: -0.5dp
- **Fit Proof for 34dp on 360dp Viewports**:
  - Standard compact phone viewport: 360dp width.
  - Screen horizontal padding: 24dp on left and right (`paddingHorizontal: 24`).
  - Available width for title = `360 - (24 * 2) = 312dp`.
  - The longest title line across all 3 screens is `"Everyone knows"` (14 characters).
  - In Plus Jakarta Sans Bold, glyph width ratios sum to 7.07 em.
  - At 34dp with -0.5 letter spacing: `7.07 * 34 + (13 * -0.5) = 233.9dp`.
  - Margin remaining = `312 - 233.9 = 78.1dp` (>25% safety clearance).
  - Therefore, at 34dp every title fits on a single line per deliberate break, guaranteeing exactly two lines on a 360dp screen without clipping or unexpected wrapping.
- **Body style**: `bodyLarge` (16dp fontSize, 24dp lineHeight, regular), fitting in 2 to 3 lines on 360dp viewports with high readability.
- **Illustration Stage (`IllustrationStage.tsx`)**:
  - Rounded rectangle using `theme.shape.extraLarge` (28dp radius).
  - Fills all space between body text and buttons (`flex: 1`, `marginTop: 32`, `marginBottom: 32`).
  - Background has a slightly deeper tint than the page and a subtle vector dot pattern rendered via `react-native-svg` `<Pattern>`.
  - Measures layout via `onLayout` and uniformly scales the 328 x 400 dp reference artboard using `fitScale`:
    `scale = Math.min(stageWidth / 328, stageHeight / 400)`, clamped between 0.6 and 1.15. Never stretches.

### 5. Swappable Component Illustrations & Avatars
- `ScheduleIllustration.tsx`: White card with soft shadow (28dp radius), overlapping teal `CalendarDays` badge with white ring, 7 day chips (Tue highlighted), and 3 shift rows (`ShiftRowMock`) with clock times and avatar clusters.
- `NotifyIllustration.tsx`: Hub and spoke illustration. Central hub has outer lavender halo ring, inner deep purple circle, white `BellRing` icon, and red unread dot. Six peripheral avatars connected via thin dashed SVG lines.
- `SwapIllustration.tsx`: Two stacked white shift rows with clock times and overlapping avatars on the right edge, a round teal `ArrowLeftRight` badge with white ring centered between them, and a third faded shift row (35% opacity) below with a fully visible (100% opacity) green `CircleCheck` badge.
- `AvatarSlot.tsx`: Circular avatar slot with a white ring token. Shows real images if configured in `avatars.ts` (currently `source: null`), falling back to a soft tinted circular token container with a Lucide `User` icon. 8 distinct slots (`avatar-1` to `avatar-8`).
- `ShiftRowMock.tsx`: Reusable shift row component supporting `barColor`, `timeText`, `rightElement`, and `faded` states.
- Accessibility: All decorative elements and text within mocks are hidden from screen readers (`accessible={false}`, `accessibilityElementsHidden={true}`, `importantForAccessibility="no-hide-descendants"`). The container provides `accessibilityRole="image"` with one concise accessible description.

### 6. Navigation, Buttons, and Hardware Back
- **Top row**: Segmented progress indicator on the left. Skip text on the right on Pages 1 and 2 ONLY.
  *Design exception*: The design image for Page 3 included a Skip button, but Page 3 deliberately omits Skip because it already provides two clear exits ("Create an account" and "Already have an account? Log in").
- **Buttons directly on page tint**:
  - Pages 1 & 2: Full-width primary "Next" button (48dp pill, `theme.colors.buttonFilledBg`).
  - Page 3: Full-width primary "Create an account" (`/signup`) and text button "Already have an account? Log in" (`/login`).
  - Skip, Create account, and Log in all set the onboarding seen flag in SecureStore.
- **Android hardware back**:
  - Pages 2 & 3: Scrolls back to previous page and intercepts back (`return true`).
  - Page 1: Leaves the app (`return false`).

### 7. Tint Tokens Mapping (Light & Dark)
All tints are mapped to semantic tokens in `colors.ts` derived from `tonalPalettes`:

| Page / Role | Light Token & Hex | Dark Token & Hex | Contrast Ratio (Light) |
|---|---|---|---|
| **Page 1 Background** | `onboardingPage1Bg`: `primary[96]` (`#E2F7FF`) | `onboardingPage1Bg`: `primary[10]` (`#001F27`) | Page background |
| **Page 1 Stage** | `onboardingPage1Stage`: `primary[90]` (`#B0ECFF`) | `onboardingPage1Stage`: `primary[17]` (`#002F39`) | Deeper cyan stage tint |
| **Page 1 Dots** | `onboardingPage1Dots`: `primary[50]` (`#00829B`) | `onboardingPage1Dots`: `primary[80]` (`#57D6F7`) | SVG pattern grid |
| **Page 1 Headline / Skip** | `onboardingPage1Text`: `primary[20]` (`#003641`) | `onboardingPage1Text`: `primary[90]` (`#B0ECFF`) | >11:1 on `#E2F7FF` |
| **Page 2 Background** | `onboardingPage2Bg`: `secondary[96]` (`#F6F1FF`) | `onboardingPage2Bg`: `secondary[10]` (`#180065`) | Page background |
| **Page 2 Stage** | `onboardingPage2Stage`: `secondary[90]` (`#E5DEFF`) | `onboardingPage2Stage`: `secondary[17]` (`#26137B`) | Deeper lavender stage tint |
| **Page 2 Dots** | `onboardingPage2Dots`: `secondary[50]` (`#756ACD`) | `onboardingPage2Dots`: `secondary[80]` (`#C7BFFF`) | SVG pattern grid |
| **Page 2 Headline / Skip** | `onboardingPage2Text`: `secondary[20]` (`#2D1C81`) | `onboardingPage2Text`: `secondary[90]` (`#E5DEFF`) | >10:1 on `#F6F1FF` |
| **Page 3 Background** | `onboardingPage3Bg`: `success[98]` (`#E8FFEE`) | `onboardingPage3Bg`: `success[10]` (`#002112`) | Page background |
| **Page 3 Stage** | `onboardingPage3Stage`: `success[94]` (`#AFFFD1`) | `onboardingPage3Stage`: `success[17]` (`#00311D`) | Deeper mint stage tint |
| **Page 3 Dots** | `onboardingPage3Dots`: `success[50]` (`#008859`) | `onboardingPage3Dots`: `success[80]` (`#62DDA1`) | SVG pattern grid |
| **Page 3 Headline** | `onboardingPage3Text`: `success[20]` (`#003822`) | `onboardingPage3Text`: `success[90]` (`#80FABC`) | >11:1 on `#E8FFEE` |

### 8. Storage Flag & Cold Start Gate
- Storage key: `rota.onboarding.v1.seen` in `expo-secure-store`.
- Error resilience: Fails safe / open. If reading SecureStore throws an error, onboarding is treated as unseen (`false`) and the user is never blocked or crashed.
- Gate routing (`index.tsx`):
  - `status === 'signedIn'`: `/home`
  - `status === 'signedOut'` and flag seen: `/login`
  - `status === 'signedOut'` and flag unseen: `/onboarding`
- Logout behavior: Logging out wipes user session tokens from SecureStore but does NOT clear `rota.onboarding.v1.seen`. Returning users land on `/login`.
- Dev helper: On the spike-gated showcase screen (`/showcase`), added "Replay onboarding" button that clears the flag via `clearOnboardingSeen()` and navigates to `/onboarding`.

### 9. Deep Link Isolation
Deep links (`rota://magic?token=...`, `rota://reset?token=...`, `rota://login`) are resolved directly by Expo Router to their respective stack routes (`/magic`, `/reset`, `/login`). They do not mount `index.tsx`, so deep link flows never encounter the onboarding gate.

## PRD Gap
`PRD.md` v1.4 defines "Onboarding" strictly in terms of post-authentication organization configuration (creating a team, selecting a billing plan, and accepting team invites in §2, §8, and §9). Pre-authentication splash branding and introductory carousels are not defined in the PRD. Requirement IDs are not invented; this decision documents the mobile architecture addition.

## Consequences
- Added `app/src/components/brand/BrandMark.tsx` and `app/src/components/brand/Splash.tsx`.
- Added `app/src/lib/onboardingStore.ts` with `hasSeenOnboarding`, `setOnboardingSeen`, and `clearOnboardingSeen`.
- Added `fitScale.ts` utility for uniform illustration scaling.
- Updated `onboardingTitle` (34dp bold, 40dp lineHeight) in `app/src/theme/typography.ts`.
- Added onboarding color tokens in `app/src/theme/colors.ts`.
- Updated `app/src/components/core/iconMap.ts`: added `User`, `Clock`, `ArrowLeftRight`, `CircleCheck`; removed `WifiOff`.
- Added `AvatarSlot.tsx` and `avatars.ts` config.
- Added `IllustrationStage.tsx` with SVG pattern dots.
- Replaced `OfflineIllustration.tsx` with `SwapIllustration.tsx`; updated `ScheduleIllustration.tsx` and `NotifyIllustration.tsx`.
- Updated `/onboarding` carousel route in `app/src/app/onboarding.tsx`.
- Added unit tests in `app/test/onboarding.test.tsx` and `app/test/fitScale.test.ts` (13 suites, 201 tests passing).
