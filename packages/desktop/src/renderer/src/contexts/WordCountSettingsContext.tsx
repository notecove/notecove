/**
 * Word Count Settings Context
 *
 * Provides global access to word count display settings:
 * - showWordCount: Show word count in the status bar
 * - includeSubfolders: Include notes from sub-folders in folder word count
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { isElectron } from '../utils/platform';

export interface WordCountSettingsContextValue {
  showWordCount: boolean;
  includeSubfolders: boolean;
  setShowWordCount: (value: boolean) => Promise<void>;
  setIncludeSubfolders: (value: boolean) => Promise<void>;
  isLoading: boolean;
}

export const WordCountSettingsContext = createContext<WordCountSettingsContextValue>({
  showWordCount: false,
  includeSubfolders: false,
  setShowWordCount: async () => {},
  setIncludeSubfolders: async () => {},
  isLoading: true,
});

interface WordCountSettingsProviderProps {
  children: React.ReactNode;
}

export const WordCountSettingsProvider: React.FC<WordCountSettingsProviderProps> = ({
  children,
}) => {
  const [showWordCount, setShowWordCountState] = useState(false);
  const [includeSubfolders, setIncludeSubfoldersState] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const loadSettings = useCallback(async (): Promise<void> => {
    if (!isElectron()) {
      setIsLoading(false);
      return;
    }

    try {
      const [enabledVal, subfoldersVal] = await Promise.all([
        window.electronAPI.appState.get('wordCountEnabled'),
        window.electronAPI.appState.get('wordCountIncludeSubfolders'),
      ]);

      // Default showWordCount to false; default includeSubfolders to false
      setShowWordCountState(enabledVal === 'true');
      setIncludeSubfoldersState(subfoldersVal === 'true');
    } catch (err) {
      console.error('Failed to load word count settings:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const setShowWordCount = useCallback(async (value: boolean): Promise<void> => {
    setShowWordCountState(value);

    if (!isElectron()) return;

    try {
      await window.electronAPI.appState.set('wordCountEnabled', value ? 'true' : 'false');
    } catch (err) {
      console.error('Failed to save word count enabled setting:', err);
    }
  }, []);

  const setIncludeSubfolders = useCallback(async (value: boolean): Promise<void> => {
    setIncludeSubfoldersState(value);

    if (!isElectron()) return;

    try {
      await window.electronAPI.appState.set('wordCountIncludeSubfolders', value ? 'true' : 'false');
    } catch (err) {
      console.error('Failed to save word count include subfolders setting:', err);
    }
  }, []);

  return (
    <WordCountSettingsContext.Provider
      value={{
        showWordCount,
        includeSubfolders,
        setShowWordCount,
        setIncludeSubfolders,
        isLoading,
      }}
    >
      {children}
    </WordCountSettingsContext.Provider>
  );
};

/**
 * Hook to access word count settings
 */
export function useWordCountSettings(): WordCountSettingsContextValue {
  return useContext(WordCountSettingsContext);
}
