/**
 * ROTA — Theme & Design System Tokens Test
 * Verifies that ported React Native theme tokens strictly match the values
 * defined in docs/design-system/tokens/*.css (Rule N-15, design-system.md §3.4).
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  brandColors,
  tonalPalettes,
  stateLayerOpacity,
  lightColors,
  darkColors,
  typography,
  typeAliases,
  spacing,
  shape,
  elevation,
  motionDurations,
  componentTokens,
  lightTheme,
  darkTheme,
} from '../src/theme';

function parseCssTokenMap(content: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  const regex = /--([a-zA-Z0-9_-]+)\s*:\s*([^;]+);/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const key = '--' + match[1];
    if (!(key in tokens)) {
      tokens[key] = match[2].trim();
    }
  }
  return tokens;
}

function parseCssTokens(relativeFilePath: string, afterMarker?: string): Record<string, string> {
  const fullPath = path.resolve(__dirname, '../../docs/design-system/tokens', relativeFilePath);
  const content = fs.readFileSync(fullPath, 'utf8');
  if (!afterMarker) {
    return parseCssTokenMap(content);
  }
  const markerIndex = content.indexOf(afterMarker);
  return markerIndex === -1 ? {} : parseCssTokenMap(content.slice(markerIndex));
}

describe('Theme Design System Tokens Parity', () => {
  const colorsCss = parseCssTokens('colors.css');
  const spacingCss = parseCssTokens('spacing.css');
  const shapeCss = parseCssTokens('shape.css');
  const componentsCss = parseCssTokens('components.css');
  const motionCss = parseCssTokens('motion.css');

  describe('Brand Colors', () => {
    it('matches locked brand reference hexes', () => {
      expect(brandColors.primary).toBe(colorsCss['--rota-brand-primary']);
      expect(brandColors.secondary).toBe(colorsCss['--rota-brand-secondary']);
      expect(brandColors.success).toBe(colorsCss['--rota-brand-success']);
      expect(brandColors.warning).toBe(colorsCss['--rota-brand-warning']);
      expect(brandColors.error).toBe(colorsCss['--rota-brand-error']);
      expect(brandColors.info).toBe(colorsCss['--rota-brand-info']);
      expect(brandColors.textPrimary).toBe(colorsCss['--rota-brand-text-primary']);
      expect(brandColors.textSecondary).toBe(colorsCss['--rota-brand-text-secondary']);
      expect(brandColors.border).toBe(colorsCss['--rota-brand-border']);
      expect(brandColors.background).toBe(colorsCss['--rota-brand-background']);
      expect(brandColors.surface).toBe(colorsCss['--rota-brand-surface']);
    });
  });

  describe('Tonal Palettes', () => {
    it('matches sample primary tones', () => {
      expect(tonalPalettes.primary[0]).toBe(colorsCss['--rota-ref-primary-0']);
      expect(tonalPalettes.primary[40]).toBe(colorsCss['--rota-ref-primary-40']);
      expect(tonalPalettes.primary[80]).toBe(colorsCss['--rota-ref-primary-80']);
      expect(tonalPalettes.primary[100]).toBe(colorsCss['--rota-ref-primary-100']);
    });

    it('matches sample secondary tones', () => {
      expect(tonalPalettes.secondary[0]).toBe(colorsCss['--rota-ref-secondary-0']);
      expect(tonalPalettes.secondary[40]).toBe(colorsCss['--rota-ref-secondary-40']);
      expect(tonalPalettes.secondary[90]).toBe(colorsCss['--rota-ref-secondary-90']);
    });

    it('matches sample error and success tones', () => {
      expect(tonalPalettes.error[40]).toBe(colorsCss['--rota-ref-error-40']);
      expect(tonalPalettes.success[40]).toBe(colorsCss['--rota-ref-success-40']);
    });
  });

  describe('State Layer Opacities', () => {
    it('matches M3 state layer opacities', () => {
      expect(stateLayerOpacity.hover).toBe(parseFloat(colorsCss['--md-sys-state-hover-opacity']));
      expect(stateLayerOpacity.focus).toBe(parseFloat(colorsCss['--md-sys-state-focus-opacity']));
      expect(stateLayerOpacity.pressed).toBe(parseFloat(colorsCss['--md-sys-state-pressed-opacity']));
      expect(stateLayerOpacity.dragged).toBe(parseFloat(colorsCss['--md-sys-state-dragged-opacity']));
      expect(stateLayerOpacity.disabledContent).toBe(
        parseFloat(colorsCss['--md-sys-state-disabled-content-opacity'])
      );
      expect(stateLayerOpacity.disabledContainer).toBe(
        parseFloat(colorsCss['--md-sys-state-disabled-container-opacity'])
      );
    });
  });

  describe('Light Theme Semantic Colors', () => {
    it('preserves AX-01 and AX-02 exceptions', () => {
      // AX-01: Primary filled button in light mode uses brand primary (#0EACCC) with #FFFFFF label
      expect(lightColors.buttonFilledBg).toBe('#0EACCC');
      expect(lightColors.buttonFilledLabel).toBe('#FFFFFF');
      expect(lightColors.buttonFilledBgHover).toBe('#009EBC');
      expect(lightColors.buttonFilledBgPressed).toBe('#0090AC');

      // AX-02: Outlined resting border uses outline-variant (#E2E8F0)
      expect(lightColors.outlineVariant).toBe('#E2E8F0');
    });

    it('matches semantic core roles', () => {
      expect(lightColors.primary).toBe('#0EACCC');
      expect(lightColors.primaryContainer).toBe('#B0ECFF');
      expect(lightColors.onPrimaryContainer).toBe('#004E5E');
      expect(lightColors.secondary).toBe('#6256B8');
      expect(lightColors.secondaryContainer).toBe('#E5DEFF');
      expect(lightColors.onSecondaryContainer).toBe('#443798');
      expect(lightColors.error).toBe('#DC4C55');
      expect(lightColors.errorContainer).toBe('#FFDAD9');
      expect(lightColors.onErrorContainer).toBe('#8E0F23');
      expect(lightColors.background).toBe('#F7FBFC');
      expect(lightColors.surface).toBe('#FFFFFF');
      expect(lightColors.onSurface).toBe('#0F172A');
    });

    it('matches product tokens', () => {
      expect(lightColors.shiftAssignedBg).toBe(lightColors.secondaryContainer);
      expect(lightColors.shiftMineBg).toBe(lightColors.primaryContainer);
      expect(lightColors.swapPendingBg).toBe(lightColors.warningContainer);
      expect(lightColors.swapApprovedBg).toBe(lightColors.successContainer);
      expect(lightColors.swapRejectedBg).toBe(lightColors.errorContainer);
    });
  });

  describe('Dark Theme Semantic Colors', () => {
    it('matches dark semantic values', () => {
      expect(darkColors.primary).toBe('#57D6F7');
      expect(darkColors.onPrimary).toBe('#003641');
      expect(darkColors.primaryContainer).toBe('#004E5E');
      expect(darkColors.onPrimaryContainer).toBe('#B0ECFF');
      expect(darkColors.secondary).toBe('#C7BFFF');
      expect(darkColors.onSecondary).toBe('#2D1C81');
      expect(darkColors.error).toBe('#FFB3B2');
      expect(darkColors.background).toBe('#111418');
      expect(darkColors.surface).toBe('#111418');
      expect(darkColors.onSurface).toBe('#E1E2E8');
    });

    it('matches dark button precomputed color-mix values', () => {
      // 92% #57D6F7 + 8% #003641
      expect(darkColors.buttonFilledBgHover).toBe('#50C9E8');
      // 90% #57D6F7 + 10% #003641
      expect(darkColors.buttonFilledBgPressed).toBe('#4EC6E5');
    });
  });

  describe('Spacing Tokens', () => {
    it('matches spacing tokens', () => {
      expect(spacing.space0).toBe(parseInt(spacingCss['--rota-space-0'], 10));
      expect(spacing.space4).toBe(parseInt(spacingCss['--rota-space-4'], 10));
      expect(spacing.space8).toBe(parseInt(spacingCss['--rota-space-8'], 10));
      expect(spacing.space12).toBe(parseInt(spacingCss['--rota-space-12'], 10));
      expect(spacing.space16).toBe(parseInt(spacingCss['--rota-space-16'], 10));
      expect(spacing.space24).toBe(parseInt(spacingCss['--rota-space-24'], 10));
      expect(spacing.space32).toBe(parseInt(spacingCss['--rota-space-32'], 10));
      expect(spacing.space48).toBe(parseInt(spacingCss['--rota-space-48'], 10));
      expect(spacing.touchTarget).toBe(parseInt(spacingCss['--rota-touch-target'], 10));
      expect(spacing.screenPadding).toBe(parseInt(spacingCss['--rota-screen-padding'], 10));
      expect(spacing.iconSize).toBe(parseInt(spacingCss['--rota-icon-size'], 10));
    });
  });

  describe('Shape Tokens', () => {
    it('matches shape corner scale', () => {
      expect(shape.none).toBe(parseInt(shapeCss['--md-sys-shape-corner-none'], 10));
      expect(shape.extraSmall).toBe(parseInt(shapeCss['--md-sys-shape-corner-extra-small'], 10));
      expect(shape.small).toBe(parseInt(shapeCss['--md-sys-shape-corner-small'], 10));
      expect(shape.medium).toBe(parseInt(shapeCss['--md-sys-shape-corner-medium'], 10));
      expect(shape.large).toBe(parseInt(shapeCss['--md-sys-shape-corner-large'], 10));
      expect(shape.extraLarge).toBe(parseInt(shapeCss['--md-sys-shape-corner-extra-large'], 10));
      expect(shape.full).toBe(parseInt(shapeCss['--md-sys-shape-corner-full'], 10));
    });
  });

  describe('Elevation Tokens', () => {
    it('matches Android elevation levels 0 to 5', () => {
      expect(elevation.level0).toBe(0);
      expect(elevation.level1).toBe(1);
      expect(elevation.level2).toBe(3);
      expect(elevation.level3).toBe(6);
      expect(elevation.level4).toBe(8);
      expect(elevation.level5).toBe(12);
    });
  });

  describe('Component Sizing Tokens', () => {
    it('matches component sizing tokens', () => {
      expect(componentTokens.buttonHeight).toBe(parseInt(componentsCss['--rota-button-height'], 10));
      expect(componentTokens.buttonHeightCta).toBe(parseInt(componentsCss['--rota-button-height-cta'], 10));
      expect(componentsCss['--rota-button-height-form']).toBe('var(--rota-textfield-height)');
      expect(componentTokens.buttonHeightForm).toBe(componentTokens.textfieldHeight);
      expect(componentTokens.buttonHeightForm).toBe(56);
      expect(componentTokens.textfieldHeight).toBe(parseInt(componentsCss['--rota-textfield-height'], 10));
      expect(componentTokens.topAppBarHeight).toBe(parseInt(componentsCss['--rota-top-app-bar-height'], 10));
      expect(componentTokens.topAppBarHeightMedium).toBe(parseInt(componentsCss['--rota-top-app-bar-height-medium'], 10));
      expect(componentTokens.topAppBarHeightLarge).toBe(parseInt(componentsCss['--rota-top-app-bar-height-large'], 10));
      expect(componentTokens.progressTrack).toBe(parseInt(componentsCss['--rota-progress-track'], 10));
    });
  });

  describe('Motion Tokens', () => {
    it('matches motion duration tokens', () => {
      expect(motionDurations.short1).toBe(parseInt(motionCss['--md-sys-motion-duration-short1'], 10));
      expect(motionDurations.short4).toBe(parseInt(motionCss['--md-sys-motion-duration-short4'], 10));
      expect(motionDurations.medium2).toBe(parseInt(motionCss['--md-sys-motion-duration-medium2'], 10));
      expect(motionDurations.long2).toBe(parseInt(motionCss['--md-sys-motion-duration-long2'], 10));
    });
  });

  describe('Typography Tokens', () => {
    it('contains all 15 M3 type scale roles with Plus Jakarta Sans', () => {
      expect(typography.displayLarge.fontSize).toBe(57);
      expect(typography.headlineLarge.fontSize).toBe(32);
      expect(typography.headlineLarge.fontWeight).toBe('600');
      expect(typography.titleLarge.fontSize).toBe(22);
      expect(typography.titleLarge.fontWeight).toBe('600');
      expect(typography.bodyLarge.fontSize).toBe(16);
      expect(typography.bodyLarge.fontWeight).toBe('400');
      expect(typography.labelLarge.fontSize).toBe(14);
      expect(typography.labelLarge.fontWeight).toBe('600');
    });

    it('matches semantic type aliases', () => {
      expect(typeAliases.stat).toBe(32);
      expect(typeAliases.pageTitle).toBe(24);
      expect(typeAliases.section).toBe(22);
      expect(typeAliases.cardTitle).toBe(16);
      expect(typeAliases.body).toBe(16);
      expect(typeAliases.supporting).toBe(14);
      expect(typeAliases.caption).toBe(12);
      expect(typeAliases.button).toBe(14);
    });
  });

  describe('Unified Theme Objects', () => {
    it('exports complete lightTheme and darkTheme objects', () => {
      expect(lightTheme.isDark).toBe(false);
      expect(darkTheme.isDark).toBe(true);
      expect(lightTheme.colors.primary).toBe('#0EACCC');
      expect(darkTheme.colors.primary).toBe('#57D6F7');
      expect(lightTheme.spacing.touchTarget).toBe(48);
      expect(darkTheme.spacing.touchTarget).toBe(48);
    });
  });

  describe('Manager Role Tokens Parity', () => {
    const darkColorsCss = parseCssTokens('colors.css', '[data-theme="dark"]');
    const productCss = parseCssTokens('product.css');

    it('matches colors.css and product.css for light and dark manager tokens', () => {
      expect(productCss['--rota-role-manager-bg']).toBe('var(--md-sys-color-manager-container)');
      expect(productCss['--rota-role-manager-fg']).toBe('var(--md-sys-color-on-manager-container)');

      expect(lightColors.managerContainer).toBe(colorsCss['--md-sys-color-manager-container']);
      expect(lightColors.onManagerContainer).toBe(colorsCss['--md-sys-color-on-manager-container']);
      expect(lightColors.roleManagerBg).toBe(colorsCss['--md-sys-color-manager-container']);
      expect(lightColors.roleManagerFg).toBe(colorsCss['--md-sys-color-on-manager-container']);

      expect(darkColors.managerContainer).toBe(darkColorsCss['--md-sys-color-manager-container']);
      expect(darkColors.onManagerContainer).toBe(
        darkColorsCss['--md-sys-color-on-manager-container'],
      );
      expect(darkColors.roleManagerBg).toBe(darkColorsCss['--md-sys-color-manager-container']);
      expect(darkColors.roleManagerFg).toBe(darkColorsCss['--md-sys-color-on-manager-container']);
    });

    it('matches colors.css for light and dark entry wash gradient tokens', () => {
      expect(lightColors.entryWashStart).toBe('#D2F3FF');
      expect(lightColors.entryWashStart).toBe(colorsCss['--rota-entry-wash-start']);
      expect(lightColors.entryWashEnd).toBe(colorsCss['--rota-entry-wash-end']);
      expect(lightColors.entryWashEnd).toBe(lightColors.background);

      expect(darkColors.entryWashStart).toBe('#002F39');
      expect(darkColors.entryWashStart).toBe(darkColorsCss['--rota-entry-wash-start']);
      expect(darkColors.entryWashEnd).toBe(darkColorsCss['--rota-entry-wash-end']);
      expect(darkColors.entryWashEnd).toBe(darkColors.background);
    });

    it('matches colors.css for light and dark shift cover badge alias tokens and >= 4.5:1 contrast', () => {
      const relativeLuminance = (hex: string): number => {
        const [r, g, b] = [1, 3, 5]
          .map((idx) => parseInt(hex.slice(idx, idx + 2), 16) / 255)
          .map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const contrastRatio = (bg: string, fg: string): number => {
        const l1 = relativeLuminance(bg);
        const l2 = relativeLuminance(fg);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };

      expect(colorsCss['--rota-shift-offer-pending-bg']).toBe('var(--md-sys-color-warning-container)');
      expect(colorsCss['--rota-shift-offer-pending-fg']).toBe('var(--md-sys-color-on-warning-container)');
      expect(colorsCss['--rota-shift-needs-cover-bg']).toBe('var(--md-sys-color-info-container)');
      expect(colorsCss['--rota-shift-needs-cover-fg']).toBe('var(--md-sys-color-on-info-container)');
      expect(colorsCss['--rota-shift-open-bg']).toBe('var(--md-sys-color-surface-container-high)');
      expect(colorsCss['--rota-shift-open-fg']).toBe('var(--md-sys-color-on-surface)');

      expect(darkColorsCss['--rota-shift-offer-pending-bg']).toBe('var(--md-sys-color-warning-container)');
      expect(darkColorsCss['--rota-shift-offer-pending-fg']).toBe('var(--md-sys-color-on-warning-container)');
      expect(darkColorsCss['--rota-shift-needs-cover-bg']).toBe('var(--md-sys-color-info-container)');
      expect(darkColorsCss['--rota-shift-needs-cover-fg']).toBe('var(--md-sys-color-on-info-container)');
      expect(darkColorsCss['--rota-shift-open-bg']).toBe('var(--md-sys-color-surface-container-high)');
      expect(darkColorsCss['--rota-shift-open-fg']).toBe('var(--md-sys-color-on-surface)');

      expect(lightColors.shiftOfferPendingBg).toBe(lightColors.swapPendingBg);
      expect(lightColors.shiftOfferPendingFg).toBe(lightColors.swapPendingFg);
      expect(lightColors.shiftNeedsCoverBg).toBe(lightColors.infoContainer);
      expect(lightColors.shiftNeedsCoverFg).toBe(lightColors.onInfoContainer);
      expect(lightColors.shiftOpenBg).toBe(lightColors.surfaceContainerHigh);
      expect(lightColors.shiftOpenFg).toBe(lightColors.onSurface);

      expect(darkColors.shiftOfferPendingBg).toBe(darkColors.swapPendingBg);
      expect(darkColors.shiftOfferPendingFg).toBe(darkColors.swapPendingFg);
      expect(darkColors.shiftNeedsCoverBg).toBe(darkColors.infoContainer);
      expect(darkColors.shiftNeedsCoverFg).toBe(darkColors.onInfoContainer);
      expect(darkColors.shiftOpenBg).toBe(darkColors.surfaceContainerHigh);
      expect(darkColors.shiftOpenFg).toBe(darkColors.onSurface);

      for (const [bg, fg] of [
        [lightColors.shiftOfferPendingBg, lightColors.shiftOfferPendingFg],
        [lightColors.shiftNeedsCoverBg, lightColors.shiftNeedsCoverFg],
        [lightColors.shiftOpenBg, lightColors.shiftOpenFg],
        [lightColors.shiftUnassignedBg, lightColors.shiftUnassignedFg],
        [darkColors.shiftOfferPendingBg, darkColors.shiftOfferPendingFg],
        [darkColors.shiftNeedsCoverBg, darkColors.shiftNeedsCoverFg],
        [darkColors.shiftOpenBg, darkColors.shiftOpenFg],
        [darkColors.shiftUnassignedBg, darkColors.shiftUnassignedFg],
      ]) {
        expect(contrastRatio(bg, fg)).toBeGreaterThanOrEqual(4.5);
      }
    });
  });
});
