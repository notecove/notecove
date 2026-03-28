/**
 * Hook for theme preset persistence.
 *
 * Loads saved theme preset, listens for cross-window broadcasts,
 * and saves changes to appState. Migrates legacy themeMode values
 * to the new preset system on first load.
 */

import { useState, useEffect, useRef } from 'react';
import { AppStateKey } from '@notecove/shared';
import {
  type ThemePreset,
  type ThemePresetId,
  DEFAULT_PRESET_ID,
  getPresetById,
  migrateThemeModeToPreset,
} from '../themePresets';

interface ThemeState {
  themePreset: ThemePreset;
  setThemePreset: (preset: ThemePreset) => void;
  themeLoaded: boolean;
}

const VALID_PRESET_IDS: readonly string[] = [
  'light',
  'vs-code-dark',
  'github-dark',
  'warm-dark',
  'high-contrast',
];

export function useTheme(): ThemeState {
  const [themePreset, setThemePresetState] = useState<ThemePreset>(
    getPresetById(DEFAULT_PRESET_ID)
  );
  const [themeLoaded, setThemeLoaded] = useState(false);
  const themeFromBroadcastRef = useRef(false);

  // Load saved theme preference on mount, with migration from legacy themeMode
  useEffect(() => {
    const loadTheme = async (): Promise<void> => {
      try {
        const savedPreset = await window.electronAPI.appState.get(AppStateKey.ThemePreset);

        if (savedPreset && VALID_PRESET_IDS.includes(savedPreset)) {
          setThemePresetState(getPresetById(savedPreset as ThemePresetId));
        } else {
          // Migrate from legacy themeMode
          const legacyMode = await window.electronAPI.appState.get(AppStateKey.ThemeMode);
          if (legacyMode === 'dark' || legacyMode === 'light') {
            const migratedId = migrateThemeModeToPreset(legacyMode as string);
            setThemePresetState(getPresetById(migratedId));
          }
          // else: keep default (light)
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
    const cleanup = window.electronAPI.theme.onChanged((presetId) => {
      if (VALID_PRESET_IDS.includes(presetId as string)) {
        themeFromBroadcastRef.current = true;
        setThemePresetState(getPresetById(presetId as ThemePresetId));
      }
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
        await window.electronAPI.appState.set(AppStateKey.ThemePreset, themePreset.id);
      } catch (error: unknown) {
        console.error(
          'Failed to save theme:',
          error instanceof Error ? error.message : String(error)
        );
      }
    };

    void saveTheme();
  }, [themePreset, themeLoaded]);

  const setThemePreset = (preset: ThemePreset): void => {
    setThemePresetState(preset);
  };

  return { themePreset, setThemePreset, themeLoaded };
}
