/**
 * Theme Presets
 *
 * Named visual themes available in Appearance settings.
 * Each preset specifies palette values that override MUI defaults.
 */

import type { PaletteMode } from '@mui/material';

export type ThemePresetId =
  'light' | 'vs-code-dark' | 'github-dark' | 'warm-dark' | 'high-contrast';

export interface ThemePreset {
  id: ThemePresetId;
  name: string;
  mode: PaletteMode;
  colors: {
    textPrimary?: string;
    textSecondary?: string;
    backgroundDefault: string;
    backgroundPaper: string;
    primaryMain: string;
  };
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'light',
    name: 'Light',
    mode: 'light',
    colors: {
      backgroundDefault: '#FAFAFA',
      backgroundPaper: '#FFFFFF',
      // 5.5:1 on the page background (the brand #2196F3 is only 3.1:1)
      primaryMain: '#1565C0',
    },
  },
  {
    id: 'vs-code-dark',
    name: 'VS Code Dark',
    mode: 'dark',
    colors: {
      textPrimary: '#D4D4D4',
      textSecondary: '#A8A8A8',
      backgroundDefault: '#1E1E1E',
      backgroundPaper: '#252526',
      primaryMain: '#2196F3',
    },
  },
  {
    id: 'github-dark',
    name: 'GitHub Dark',
    mode: 'dark',
    colors: {
      textPrimary: '#C9D1D9',
      textSecondary: '#9BA5B0',
      backgroundDefault: '#0D1117',
      backgroundPaper: '#161B22',
      primaryMain: '#58A6FF',
    },
  },
  {
    id: 'warm-dark',
    name: 'Warm Dark',
    mode: 'dark',
    colors: {
      textPrimary: '#D6C9A8',
      textSecondary: '#A8A098',
      backgroundDefault: '#1C1814',
      backgroundPaper: '#241E18',
      primaryMain: '#E09B50',
    },
  },
  {
    id: 'high-contrast',
    name: 'High Contrast',
    mode: 'dark',
    colors: {
      // Pure black background with pure white text for maximum contrast (21:1 ratio)
      textPrimary: '#FFFFFF',
      // Secondary text uses a light yellow for >=7:1 contrast on black (15.3:1)
      textSecondary: '#FFFF66',
      backgroundDefault: '#000000',
      backgroundPaper: '#0D0D0D',
      primaryMain: '#00CFFF',
    },
  },
];

export const DEFAULT_PRESET_ID: ThemePresetId = 'light';

export function getPresetById(id: ThemePresetId): ThemePreset {
  return THEME_PRESETS.find((p) => p.id === id) ?? THEME_PRESETS[0]!;
}

/** Migrate legacy 'dark' themeMode value to a preset ID */
export function migrateThemeModeToPreset(legacyMode: string): ThemePresetId {
  return legacyMode === 'dark' ? 'vs-code-dark' : 'light';
}
