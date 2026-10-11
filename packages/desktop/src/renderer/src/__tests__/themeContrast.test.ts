/**
 * Theme contrast tests (WCAG 1.4.3, 4.5:1 for normal text).
 *
 * Every preset must keep palette colors readable both as text on the page and as a button/chip
 * background with its auto-chosen text color.
 */

import { getContrastRatio } from '@mui/material/styles';
import { THEME_PRESETS } from '../themePresets';
import { createAppTheme } from '../theme';

/** Blends a #rrggbb color over another at the given opacity (MUI selected rows use primary at 0.16) */
const blend = (fg: string, bg: string, alpha: number): string => {
  const channel = (hex: string, i: number): number => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const mixed = [0, 1, 2].map((i) =>
    Math.round(channel(fg, i) * alpha + channel(bg, i) * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  );
  return `#${mixed.join('')}`;
};

const COLORS = ['primary', 'secondary', 'error', 'warning', 'info', 'success'] as const;

describe.each(THEME_PRESETS)('theme contrast: $id', (preset) => {
  const { palette } = createAppTheme(preset);

  it.each(COLORS)('%s has enough contrast as text on the page and paper backgrounds', (name) => {
    const { main } = palette[name];
    expect(getContrastRatio(main, palette.background.default)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(main, palette.background.paper)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(COLORS)('%s has enough contrast with its contrastText as a background', (name) => {
    const { main, contrastText } = palette[name];
    expect(getContrastRatio(contrastText, main)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['primary', 'secondary'] as const)(
    'text.%s stays readable on a selected (primary-tinted) row',
    (name) => {
      const selected = blend(palette.primary.main, palette.background.paper, 0.16);
      expect(getContrastRatio(palette.text[name], selected)).toBeGreaterThanOrEqual(4.5);
    }
  );
});
