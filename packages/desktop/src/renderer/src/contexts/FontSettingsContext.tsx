/**
 * Font Settings Context
 *
 * Provides global access to body font family setting.
 * Also provides a sync getter for non-React code (like TipTap styles).
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { isElectron } from '../utils/platform';
import {
  type BodyFontFamily,
  DEFAULT_FONT_FAMILY,
  isValidFontFamily,
  getFontFamilyCss,
} from '@notecove/shared';

interface FontSettingsContextValue {
  fontFamily: BodyFontFamily;
  fontFamilyCss: string;
  setFontFamily: (value: BodyFontFamily) => Promise<void>;
  isLoading: boolean;
}

const FontSettingsContext = createContext<FontSettingsContextValue>({
  fontFamily: DEFAULT_FONT_FAMILY,
  fontFamilyCss: getFontFamilyCss(DEFAULT_FONT_FAMILY),
  setFontFamily: async () => {},
  isLoading: true,
});

// Module-level sync store for non-React code (e.g., TipTap styles)
let currentFontFamily: BodyFontFamily = DEFAULT_FONT_FAMILY;

/**
 * Get body font family synchronously (for TipTap styles)
 */
export function getBodyFontFamily(): BodyFontFamily {
  return currentFontFamily;
}

/**
 * Get body font family CSS value synchronously
 */
export function getBodyFontFamilyCss(): string {
  return getFontFamilyCss(currentFontFamily);
}

/**
 * Update the module-level sync store
 */
function updateSyncStore(fontFamily: BodyFontFamily): void {
  currentFontFamily = fontFamily;
}

interface FontSettingsProviderProps {
  children: React.ReactNode;
}

export const FontSettingsProvider: React.FC<FontSettingsProviderProps> = ({ children }) => {
  const [fontFamily, setFontFamilyState] = useState<BodyFontFamily>(DEFAULT_FONT_FAMILY);
  const [isLoading, setIsLoading] = useState(true);

  // Load settings from storage
  const loadSettings = useCallback(async (): Promise<void> => {
    if (!isElectron()) {
      setIsLoading(false);
      return;
    }

    try {
      const storedValue = await window.electronAPI.appState.get('bodyFontFamily');
      if (storedValue && isValidFontFamily(storedValue)) {
        setFontFamilyState(storedValue);
        updateSyncStore(storedValue);
      }
    } catch (err) {
      console.error('Failed to load font settings:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Load on mount
  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  // Listen for broadcasts from other windows
  useEffect(() => {
    if (!isElectron()) return;

    const unsubscribe = window.electronAPI.fontSettings.onChanged((newFontFamily) => {
      if (isValidFontFamily(newFontFamily)) {
        setFontFamilyState(newFontFamily);
        updateSyncStore(newFontFamily);
      }
    });

    return unsubscribe;
  }, []);

  const setFontFamily = useCallback(async (value: BodyFontFamily): Promise<void> => {
    setFontFamilyState(value);
    updateSyncStore(value);

    if (!isElectron()) return;

    try {
      await window.electronAPI.fontSettings.set(value);
    } catch (err) {
      console.error('Failed to save font setting:', err);
    }
  }, []);

  const fontFamilyCss = getFontFamilyCss(fontFamily);

  return (
    <FontSettingsContext.Provider
      value={{
        fontFamily,
        fontFamilyCss,
        setFontFamily,
        isLoading,
      }}
    >
      {children}
    </FontSettingsContext.Provider>
  );
};

/**
 * Hook to access font settings
 */
export function useFontSettings(): FontSettingsContextValue {
  return useContext(FontSettingsContext);
}
