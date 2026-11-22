# 0030: Cold Launch Splash Screen and 3-Screen Onboarding Carousel

Status: accepted  
Date: 2026-11-22  

## Problem
On cold launch, the application transitioned directly from the native splash screen into an unbranded loading spinner before rendering the authentication screens. First-time users had no visual orientation to Rota's core value proposition (shift creation, push notifications, and offline-first reliability), while return users experienced a brief loading spinner flicker while auth state bootstrapped.

## Design References
1. **Primary reference (Food delivery 3-screen onboarding)**:
   - Headline positioned top-left in exactly two tight lines.
   - Small muted body paragraph beneath the title.
   - Large vector illustration occupying the lower 60% of the screen, anchored to the bottom and cropped by the screen edge on the right or bottom.
   - Distinct soft background tint per page from design tokens, making swiping feel like progressing through a unified set.
   - Segmented progress indicator at the top left with Skip button on the right.
2. **Secondary references (Mobbin)**:
   - **monday.com**: Product illustrations built from structural mini app mocks (cards, day chips, avatars, and gray text bars) rather than stock photography or static screenshots, maintaining visual fidelity across both light and dark themes.
   - **Grok Bot & ClickUp**: Bottom-pinned layout with full-width primary CTA button (48dp height) and quiet secondary text button underneath on the final page.

## Choice
Implement a branded JavaScript splash screen (`Splash` with placeholder `BrandMark`) held for at least 600ms on cold start, followed by an authoritative client gate routing to a 3-screen horizontally paged carousel (`/onboarding`) on first launch, or `/login` once seen.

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
  - Title: `Built for patchy\nnetworks.`
  - Body: `Your shifts stay available offline and sync as soon as you reconnect.`

### 4. Typography & Fixed Headline Token
- Headline style: Fixed across all three pages using a new typography token `onboardingTitle` (30dp fontSize, 36dp lineHeight [1.2x], 700 weight, -0.5 letter spacing).
- Why 30dp: At 360dp screen width with 16dp horizontal margins (328dp available width), 30dp is the largest size in the type scale where the longest line ("Built for patchy", 16 characters) fits on a single line in Plus Jakarta Sans Bold without wrapping. This guarantees exactly two lines across all three pages at default system font scale.

### 5. Swappable Component Illustrations
Illustrations are isolated into dedicated, swappable components under `app/src/components/onboarding/illustrations/`:
- `ScheduleIllustration.tsx`: Schedule card with 5 day chips (Tuesday highlighted), 3 shift rows (`ShiftRowMock`), and an overlapping `CalendarDays` badge, bleeding off the right edge.
- `NotifyIllustration.tsx`: Two stacked notification cards (back card offset and dimmed), front card with `BellRing` in a tinted circle with an unread dot, bleeding off the bottom edge.
- `OfflineIllustration.tsx`: Large shift row mock with an overlapping `WifiOff` badge and a small `CheckCircle` badge at the bottom right.
- Accessibility: All decorative child elements are hidden from screen readers (`accessible={false}`, `accessibilityElementsHidden={true}`, `importantForAccessibility="no-hide-descendants"`). The container has `accessibilityRole="image"` and a concise accessibility description.
- Theming: Built entirely from Views and theme container/outline tokens, rendering crisp in both light and dark themes without raster artifacts.

### 6. Navigation, Buttons, and Hardware Back
- Progress indicator: `SegmentedProgress.tsx` renders 3 segments. Earlier and current segments are filled; later segments are dim. Segment color transitions animate via React Native `Animated` (JS-driven). If system reduce-motion is enabled, transitions apply immediately without animation.
- Button heights: CTA buttons use 48dp height (`theme.components.buttonHeightCta` per Decision 0024).
- Actions:
  - Pages 1 & 2: Top "Skip" button (touch target >= 48dp) and bottom "Next" button.
  - Page 3: Bottom "Create an account" (primary CTA) and text button "Already have an account? Log in".
  - Skip, Create account, and Log in all set the onboarding flag.
- Android hardware back button:
  - On Page 2 or 3 (`currentIndex > 0`): Scrolls back to previous page and returns `true` (intercepts back event).
  - On Page 1 (`currentIndex === 0`): Returns `false` (allows default app exit).

### 7. Storage Flag & Cold Start Gate
- Storage key: `rota.onboarding.v1.seen` in `expo-secure-store`.
- Error resilience: Fails safe / open. If reading SecureStore throws an error, onboarding is treated as unseen (`false`) and the user is never blocked or crashed.
- Gate routing (`index.tsx`):
  - `status === 'signedIn'`: `/home`
  - `status === 'signedOut'` and flag seen: `/login`
  - `status === 'signedOut'` and flag unseen: `/onboarding`
- Logout behavior: Logging out wipes user session tokens from SecureStore but does NOT clear `rota.onboarding.v1.seen`. Returning users land on `/login`.
- Dev helper: On the spike-gated showcase screen (`/showcase`), added "Replay onboarding" button that clears the flag via `clearOnboardingSeen()` and navigates to `/onboarding`.

### 8. Deep Link Isolation
Deep links (`rota://magic?token=...`, `rota://reset?token=...`, `rota://login`) are resolved directly by Expo Router to their respective stack routes (`/magic`, `/reset`, `/login`). They do not mount `index.tsx`, so deep link flows never encounter the onboarding gate.

## PRD Gap
`PRD.md` v1.4 defines "Onboarding" strictly in terms of post-authentication organization configuration (creating a team, selecting a billing plan, and accepting team invites in §2, §8, and §9). Pre-authentication splash branding and introductory carousels are not defined in the PRD. Requirement IDs are not invented; this decision documents the mobile architecture addition.

## Consequences
- Added `app/src/components/brand/BrandMark.tsx` and `app/src/components/brand/Splash.tsx`.
- Added `app/src/lib/onboardingStore.ts` with `hasSeenOnboarding`, `setOnboardingSeen`, and `clearOnboardingSeen`.
- Added `onboardingTitle` (30dp bold) to `app/src/theme/typography.ts`.
- Added Lucide icons `CalendarDays`, `BellRing`, `WifiOff`, and `CircleCheck` to `app/src/components/core/iconMap.ts`.
- Added onboarding illustrations under `app/src/components/onboarding/illustrations/` and `SegmentedProgress.tsx`.
- Added `/onboarding` carousel route in `app/src/app/onboarding.tsx`.
- Updated `app/src/app/index.tsx` to hold Splash for 600ms and route based on auth status and onboarding flag.
- Updated `app/src/app/_layout.tsx` to include `/onboarding` as a public route and hide native splash when fonts load.
- Added "Replay onboarding" helper to `app/src/app/showcase.tsx`.
- Added unit tests in `app/test/onboarding.test.tsx` (19 tests) and updated `app/test/authScreens.test.tsx` (75 tests).
