/**
 * themePresets Tests
 */

import { THEME_PRESETS, getPresetById } from '../themePresets';

describe('themePresets', () => {
  describe('WCAG D-10: High Contrast preset', () => {
    it('should include a High Contrast preset', () => {
      const hcPreset = THEME_PRESETS.find((p) => p.id === 'high-contrast');
      expect(hcPreset).toBeDefined();
    });

    it('High Contrast preset should be named "High Contrast"', () => {
      const hcPreset = THEME_PRESETS.find((p) => p.id === 'high-contrast');
      expect(hcPreset?.name).toBe('High Contrast');
    });

    it('High Contrast preset should have black background', () => {
      const hcPreset = THEME_PRESETS.find((p) => p.id === 'high-contrast');
      expect(hcPreset?.colors.backgroundDefault).toBe('#000000');
    });

    it('High Contrast preset should have white primary text', () => {
      const hcPreset = THEME_PRESETS.find((p) => p.id === 'high-contrast');
      expect(hcPreset?.colors.textPrimary).toBe('#FFFFFF');
    });

    it('getPresetById should return High Contrast preset', () => {
      const hcPreset = getPresetById('high-contrast');
      expect(hcPreset).toBeDefined();
      expect(hcPreset.id).toBe('high-contrast');
    });
  });

  describe('WCAG D-12: secondary text contrast', () => {
    it('VS Code Dark secondary text should be at least #A8A8A8', () => {
      const vsCodeDark = THEME_PRESETS.find((p) => p.id === 'vs-code-dark');
      expect(vsCodeDark?.colors.textSecondary).toBe('#A8A8A8');
    });

    it('Warm Dark secondary text should be at least #A8A098', () => {
      const warmDark = THEME_PRESETS.find((p) => p.id === 'warm-dark');
      expect(warmDark?.colors.textSecondary).toBe('#A8A098');
    });
  });
});
