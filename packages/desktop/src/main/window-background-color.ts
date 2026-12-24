/**
 * Window Background Color
 *
 * Resolves the correct BrowserWindow backgroundColor based on the user's
 * selected theme preset stored in the database. Setting this prevents the
 * default white flash before React renders.
 */

import { nativeTheme } from 'electron';
import { AppStateKey } from '@notecove/shared';
import { THEME_PRESETS } from '../renderer/src/themePresets';
import type { ThemePresetId } from '../renderer/src/themePresets';

/** Subset of Database needed for theme lookup */
interface DatabaseLike {
  getState(key: string): Promise<string | null | undefined>;
}

const FALLBACK_LIGHT = '#FAFAFA';
const FALLBACK_DARK = '#1E1E1E';

/**
 * Resolve the BrowserWindow backgroundColor from the user's stored theme preset.
 * Falls back to system dark-mode detection if the database is unavailable or has no value.
 */
export async function getWindowBackgroundColor(
  database: DatabaseLike | null | undefined
): Promise<string> {
  try {
    if (database) {
      const presetId = await database.getState(AppStateKey.ThemePreset);
      if (presetId) {
        const preset = THEME_PRESETS.find((p) => p.id === (presetId as ThemePresetId));
        if (preset) {
          return preset.colors.backgroundDefault;
        }
      }
    }
  } catch {
    // DB error — fall through to system heuristic
  }

  // Fallback: use system dark-mode as a heuristic
  return nativeTheme.shouldUseDarkColors ? FALLBACK_DARK : FALLBACK_LIGHT;
}
