/**
 * Hook for theme mode persistence.
 *
 * Loads saved theme preference, listens for cross-window broadcasts,
 * and saves changes to appState. Skips redundant saves when the
 * change originated from a broadcast.
 */

import { useState, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { PaletteMode } from '@mui/material';
import { AppStateKey } from '@notecove/shared';

const THEME_MODE_KEY = AppStateKey.ThemeMode as string;

export interface ThemeModeState {
  themeMode: PaletteMode;
  setThemeMode: Dispatch<SetStateAction<PaletteMode>>;
  themeLoaded: boolean;
}

export function useThemeMode(): ThemeModeState {
  const [themeMode, setThemeMode] = useState<PaletteMode>('light');
  const [themeLoaded, setThemeLoaded] = useState(false);
  const themeFromBroadcastRef = useRef(false);

  // Load saved theme preference on mount
  useEffect(() => {
    const loadTheme = async (): Promise<void> => {
      try {
        const saved = await window.electronAPI.appState.get(THEME_MODE_KEY);
        if (saved === 'dark' || saved === 'light') {
          setThemeMode(saved as PaletteMode);
        }
      } catch (error: unknown) {
        console.error(
          'Failed to load theme:',
          error instanceof Error ? error.message : String(error)
        );
      } finally {
        setThemeLoaded(true);
      }
    };

    void loadTheme();
  }, []);

  // Listen for theme change broadcasts from main process
  useEffect(() => {
    const cleanup = window.electronAPI.theme.onChanged((newTheme) => {
      themeFromBroadcastRef.current = true;
      setThemeMode(newTheme);
    });

    return cleanup;
  }, []);

  // Save theme preference when it changes (only after initial load)
  // Skip if the change came from a broadcast (already saved by main process)
  useEffect(() => {
    if (!themeLoaded) return;

    if (themeFromBroadcastRef.current) {
      themeFromBroadcastRef.current = false;
      return;
    }

    const saveTheme = async (): Promise<void> => {
      try {
        await window.electronAPI.appState.set(THEME_MODE_KEY, themeMode);
      } catch (error: unknown) {
        console.error(
          'Failed to save theme:',
          error instanceof Error ? error.message : String(error)
        );
      }
    };

    void saveTheme();
  }, [themeMode, themeLoaded]);

  return { themeMode, setThemeMode, themeLoaded };
}
