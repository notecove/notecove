/**
 * Outline TOC Settings Context
 *
 * Provides global access to the outline table-of-contents panel setting.
 * Default: enabled (true).
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { isElectron } from '../utils/platform';

interface OutlineTocSettingsContextValue {
  showOutlineToc: boolean;
  setShowOutlineToc: (value: boolean) => Promise<void>;
  isLoading: boolean;
}

const OutlineTocSettingsContext = createContext<OutlineTocSettingsContextValue>({
  showOutlineToc: true,
  setShowOutlineToc: async () => {},
  isLoading: true,
});

interface OutlineTocSettingsProviderProps {
  children: React.ReactNode;
}

export const OutlineTocSettingsProvider: React.FC<OutlineTocSettingsProviderProps> = ({
  children,
}) => {
  const [showOutlineToc, setShowOutlineTocState] = useState(true);
  const [isLoading, setIsLoading] = useState(true);

  const loadSettings = useCallback(async (): Promise<void> => {
    if (!isElectron()) {
      setIsLoading(false);
      return;
    }

    try {
      const stored = await window.electronAPI.appState.get('showOutlineToc');
      // Default to true if not set
      setShowOutlineTocState(stored !== 'false');
    } catch (err) {
      console.error('Failed to load outline TOC setting:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const setShowOutlineToc = useCallback(async (value: boolean): Promise<void> => {
    setShowOutlineTocState(value);
    if (!isElectron()) return;

    try {
      await window.electronAPI.appState.set('showOutlineToc', value ? 'true' : 'false');
    } catch (err) {
      console.error('Failed to save outline TOC setting:', err);
    }
  }, []);

  return (
    <OutlineTocSettingsContext.Provider
      value={{
        showOutlineToc,
        setShowOutlineToc,
        isLoading,
      }}
    >
      {children}
    </OutlineTocSettingsContext.Provider>
  );
};

/**
 * Hook to access outline TOC settings
 */
export function useOutlineTocSettings(): OutlineTocSettingsContextValue {
  return useContext(OutlineTocSettingsContext);
}
