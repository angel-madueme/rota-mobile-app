# 0025: Replace Material Symbols Outlined Font with Lucide React Native SVG Icons
Status: accepted
Date: 2026-11-12

## Problem
The initial design system specification ported Material Symbols Outlined as a bundled TrueType font file. In practice on mobile:
1. **Excessive Asset Size**: Bundling `MaterialSymbolsOutlined.ttf` added 10,744,832 bytes (~10.25 MB) of binary font data to the app asset bundle, bloating download size and APK footprint.
2. **Splash Screen Delay**: Loading an ~11MB font via `useFonts` (`expo-font`) held the native splash screen open on cold start.
3. **Text Glyph Inconsistencies**: Rendering icons via Unicode codepoints in `<Text>` components led to font baseline drift, text padding inconsistencies across Android device manufacturers, and reliance on a 92KB static `glyphMap.ts` mapping.
4. **Variable Font Limitations**: React Native cannot leverage Material Symbols variable font axes (`FILL`, `wght`, `GRAD`, `opsz`).

## Options considered
1. **Status quo**: Retain `MaterialSymbolsOutlined.ttf` (10.74 MB), `glyphMap.ts`, and text-based icon rendering.
2. **Subsetting Material Symbols TTF**: Extract only the ~30 glyphs used into a trimmed TTF font. (Reduces file size but retains font baseline drift, requires brittle extraction scripts, and adds friction whenever a new screen needs an icon).
3. **`lucide-react-native` + `react-native-svg`**: Port all iconography to Lucide React Native vector SVG components with individual tree-shaken imports, an `iconStrokeWidth` design token, and semantic name mapping.

## Choice
Option 3: Adopt `lucide-react-native` (v1.72.0) with `react-native-svg` (v15.16.0).

## Why
1. **Asset Size Reduction**: Deleting `MaterialSymbolsOutlined.ttf` saves 10,744,832 bytes (~10.25 MB / 10,493 KB) of binary asset weight from the mobile bundle.
2. **Consistent Layout & No Baseline Drift**: Lucide SVG components render inside precise, non-clipping bounding boxes (`width: iconSize`, `height: iconSize`), ensuring vertical centering with adjacent text across Button, TextField, Alert, EmptyState, and TopAppBar.
3. **Design System Integration**: Added semantic token `iconStrokeWidth: 2` (theme components token) to standardize stroke weight across all screens without hardcoding.
4. **Faster Cold Launch**: Root layout `useFonts` now only loads the four static Plus Jakarta Sans weights (Regular, Medium, SemiBold, Bold; ~528 KB total), allowing the native splash screen to hide faster.
5. **Full Backward Compatibility**: `iconMap.ts` maps clean semantic names (`mail`, `lock`, `eye`, `eye-off`, `plus`, `clock`, `calendar`, `swap`, etc.) while retaining legacy Material Symbols names as aliases, so callers and tests require zero breaking changes.

## Consequences
- Approved dependencies added to `app/package.json` and `AGENTS.md` section 5.1: `react-native-svg` (`15.16.0` via `npx expo install`) and `lucide-react-native` (`^1.72.0` via `npm install`).
- Native Code Requirement: Because `react-native-svg` introduces Android native code (C++/Java SVG view rendering), existing development builds on physical devices cannot render icons until a new development build is generated (`eas build --profile development --platform android`).
- Deleted obsolete files: `app/assets/fonts/MaterialSymbolsOutlined.ttf`, `app/assets/fonts/MaterialSymbolsOutlined.codepoints`, and `app/src/components/core/glyphMap.ts`.
- Rewrote `app/src/components/core/Icon.tsx` and created `app/src/components/core/iconMap.ts` importing individual Lucide components.
- Added `iconStrokeWidth: 2` token in `app/src/theme/components.ts`.
- Updated `app/src/app/_layout.tsx` to load only Plus Jakarta Sans weights.
- Added visual "Icon Grid" bounding-box section to `app/src/app/showcase.tsx` testing 16, 20, 24, and 32dp inside visible 1dp outline boxes.
- Updated unit test suite in `app/test/components.test.tsx` to verify SVG rendering, accessibility roles, and non-throwing execution for every registered icon.
