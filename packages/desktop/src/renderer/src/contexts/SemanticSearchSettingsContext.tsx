/**
 * Semantic Search Settings Context
 *
 * Provides global access to the semantic search enabled/disabled setting.
 * Default: disabled (false). When enabled, the embedding model is loaded
 * lazily on first use and background indexing begins.
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { isElectron } from '../utils/platform';

interface SemanticSearchSettingsContextValue {
  semanticSearchEnabled: boolean;
  setSemanticSearchEnabled: (value: boolean) => Promise<void>;
  isLoading: boolean;
}

const SemanticSearchSettingsContext = createContext<SemanticSearchSettingsContextValue>({
  semanticSearchEnabled: false,
  setSemanticSearchEnabled: async () => {},
  isLoading: true,
});

interface SemanticSearchSettingsProviderProps {
  children: React.ReactNode;
}

export const SemanticSearchSettingsProvider: React.FC<SemanticSearchSettingsProviderProps> = ({
  children,
}) => {
  const [semanticSearchEnabled, setEnabledState] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const loadSettings = useCallback(async (): Promise<void> => {
    if (!isElectron()) {
      setIsLoading(false);
      return;
    }

    try {
      const stored = await window.electronAPI.appState.get('semanticSearchEnabled');
      setEnabledState(stored === 'true');
    } catch (err) {
      console.error('Failed to load semantic search setting:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const setSemanticSearchEnabled = useCallback(async (value: boolean): Promise<void> => {
    setEnabledState(value);
    if (!isElectron()) return;

    try {
      await window.electronAPI.appState.set('semanticSearchEnabled', value ? 'true' : 'false');
    } catch (err) {
      console.error('Failed to save semantic search setting:', err);
    }
  }, []);

  return (
    <SemanticSearchSettingsContext.Provider
      value={{
        semanticSearchEnabled,
        setSemanticSearchEnabled,
        isLoading,
      }}
    >
      {children}
    </SemanticSearchSettingsContext.Provider>
  );
};

export function useSemanticSearchSettings(): SemanticSearchSettingsContextValue {
  return useContext(SemanticSearchSettingsContext);
}
