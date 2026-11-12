---
name: rota-design
description: Use this skill to generate well-branded interfaces and assets for Rota (Android shift-scheduling app, Material Design 3), either for production or throwaway prototypes/mocks/etc. Contains essential design guidelines, colors, type, fonts, assets, and UI kit components for prototyping.
user-invocable: true
---

Read the readme.md file within this skill, and explore the other available files.
If creating visual artifacts (slides, mocks, throwaway prototypes, etc), copy assets out and create static HTML files for the user to view. If working on production code, you can copy assets and read the rules here to become an expert in designing with this brand.
If the user invokes this skill without any other guidance, ask them what they want to build or design, ask some questions, and act as an expert designer who outputs HTML artifacts _or_ production code, depending on the need.

Key rules: never alter the six locked brand hexes; filled primary buttons are #0EACCC with white labels (documented contrast exception AX-01); use `--md-sys-color-text-primary-accessible` for primary-coloured text; every status = container colour + icon + label; Plus Jakarta Sans only; Material Symbols Outlined icons (replaced by Lucide SVG icons on mobile per Decision 0025); 16dp screen/card padding, 8dp icon gap, 48dp touch targets.
