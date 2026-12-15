In-app splash screen (`app/src/components/brand/Splash.tsx`), shown while session restore or initial font loading completes.

Layout inside `<GradientBackground>`:
1. Centered `72 x 72 dp` `BrandMark` logo (`theme.colors.primary` rounded square with `#FFFFFF` `"R"`, `16 dp` radius). Note: `#FFFFFF` on dark mode `#57D6F7` (`1.70:1`) is preserved untouched as a shared brand mark pending owner brand review (Decision 0055).
2. Conditional cold-start server wake `Alert` (`tone="info"`, title `"Waking the server up"`, body `"This can take up to a minute on free/dormant backend instances."`) anchored near the bottom (`bottom: 48`, `24 dp` side margin) after 5 seconds (`useServerWakeNotice`).

Native `expo-splash-screen` config in `app/app.json` is unchanged and requires separate artwork and a native build.
