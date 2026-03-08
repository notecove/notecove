/**
 * Spellcheck Settings Context
 *
 * Provides global access to spellcheck setting:
 * - spellcheckEnabled: Enable/disable spellcheck in the editor
 *
 * Also provides sync getter for non-React code.
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { isElectron } from '../utils/platform';

interface SpellcheckSettingsContextValue {
  spellcheckEnabled: boolean;
  setSpellcheckEnabled: (value: boolean) => Promise<void>;
  isLoading: boolean;
}

const SpellcheckSettingsContext = createContext<SpellcheckSettingsContextValue>({
  spellcheckEnabled: true,
  setSpellcheckEnabled: async () => {},
  isLoading: true,
});

// Module-level sync store for non-React code
let currentSpellcheckEnabled = true;

/**
 * Get spellcheck enabled setting synchronously
 */
export function getSpellcheckEnabled(): boolean {
  return currentSpellcheckEnabled;
}

/**
 * Update the module-level sync store (called by SpellcheckSettingsSync)
 */
function updateSyncStore(spellcheckEnabled: boolean): void {
  currentSpellcheckEnabled = spellcheckEnabled;
}

interface SpellcheckSettingsProviderProps {
  children: React.ReactNode;
}

export const SpellcheckSettingsProvider: React.FC<SpellcheckSettingsProviderProps> = ({
  children,
}) => {
  const [spellcheckEnabled, setSpellcheckEnabledState] = useState(true);
  const [isLoading, setIsLoading] = useState(true);

  const loadSettings = useCallback(async (): Promise<void> => {
    if (!isElectron()) {
      setIsLoading(false);
      return;
    }

    try {
      const val = await window.electronAPI.appState.get('spellcheckEnabled');
      // Default to true if not set
      setSpellcheckEnabledState(val !== 'false');
    } catch (err) {
      console.error('Failed to load spellcheck settings:', err);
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

    const unsubscribe = window.electronAPI.spellcheckSettings.onChanged(() => {
      void loadSettings();
    });

    return unsubscribe;
  }, [loadSettings]);

  const setSpellcheckEnabled = useCallback(async (value: boolean): Promise<void> => {
    setSpellcheckEnabledState(value);

    if (!isElectron()) return;

    try {
      await window.electronAPI.appState.set('spellcheckEnabled', value ? 'true' : 'false');
    } catch (err) {
      console.error('Failed to save spellcheck setting:', err);
    }
  }, []);

  return (
    <SpellcheckSettingsContext.Provider
      value={{
        spellcheckEnabled,
        setSpellcheckEnabled,
        isLoading,
      }}
    >
      {children}
    </SpellcheckSettingsContext.Provider>
  );
};

/**
 * Hook to access spellcheck settings
 */
export function useSpellcheckSettings(): SpellcheckSettingsContextValue {
  return useContext(SpellcheckSettingsContext);
}

/**
 * Sync component that updates the module-level store
 * Must be rendered inside SpellcheckSettingsProvider
 */
export const SpellcheckSettingsSync: React.FC = () => {
  const { spellcheckEnabled } = useSpellcheckSettings();

  useEffect(() => {
    updateSyncStore(spellcheckEnabled);
  }, [spellcheckEnabled]);

  return null;
};
