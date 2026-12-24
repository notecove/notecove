/**
 * Word Count Settings Context
 *
 * Provides global access to word count display settings:
 * - showWordCount: Show word count in the status bar
 * - includeSubfolders: Include notes from sub-folders in folder word count
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { isElectron } from '../utils/platform';
import { type NumberFormat } from '../utils/documentStats';

export type { NumberFormat };

export interface WordCountSettingsContextValue {
  showWordCount: boolean;
  showFolderWordCount: boolean;
  includeSubfolders: boolean;
  showReadingTime: boolean;
  wpm: number;
  numberFormat: NumberFormat;
  setShowWordCount: (value: boolean) => Promise<void>;
  setShowFolderWordCount: (value: boolean) => Promise<void>;
  setIncludeSubfolders: (value: boolean) => Promise<void>;
  setShowReadingTime: (value: boolean) => Promise<void>;
  setWpm: (value: number) => Promise<void>;
  setNumberFormat: (value: NumberFormat) => Promise<void>;
  isLoading: boolean;
}

export const WordCountSettingsContext = createContext<WordCountSettingsContextValue>({
  showWordCount: false,
  showFolderWordCount: true,
  includeSubfolders: false,
  showReadingTime: false,
  wpm: 200,
  numberFormat: 'system',
  setShowWordCount: async () => {},
  setShowFolderWordCount: async () => {},
  setIncludeSubfolders: async () => {},
  setShowReadingTime: async () => {},
  setWpm: async () => {},
  setNumberFormat: async () => {},
  isLoading: true,
});

interface WordCountSettingsProviderProps {
  children: React.ReactNode;
}

export const WordCountSettingsProvider: React.FC<WordCountSettingsProviderProps> = ({
  children,
}) => {
  const [showWordCount, setShowWordCountState] = useState(false);
  const [showFolderWordCount, setShowFolderWordCountState] = useState(true);
  const [includeSubfolders, setIncludeSubfoldersState] = useState(false);
  const [showReadingTime, setShowReadingTimeState] = useState(false);
  const [wpm, setWpmState] = useState(200);
  const [numberFormat, setNumberFormatState] = useState<NumberFormat>('system');
  const [isLoading, setIsLoading] = useState(true);

  const loadSettings = useCallback(async (): Promise<void> => {
    if (!isElectron()) {
      setIsLoading(false);
      return;
    }

    try {
      const [enabledVal, folderVal, subfoldersVal, readingTimeVal, wpmVal, numberFormatVal] =
        await Promise.all([
          window.electronAPI.appState.get('wordCountEnabled'),
          window.electronAPI.appState.get('wordCountShowFolderCount'),
          window.electronAPI.appState.get('wordCountIncludeSubfolders'),
          window.electronAPI.appState.get('wordCountShowReadingTime'),
          window.electronAPI.appState.get('wordCountWpm'),
          window.electronAPI.appState.get('wordCountNumberFormat'),
        ]);

      setShowWordCountState(enabledVal === 'true');
      // Default folder count to true (null means not yet set)
      setShowFolderWordCountState(folderVal !== 'false');
      setIncludeSubfoldersState(subfoldersVal === 'true');
      setShowReadingTimeState(readingTimeVal === 'true');
      setWpmState(wpmVal !== null ? parseInt(wpmVal, 10) || 200 : 200);
      setNumberFormatState(
        numberFormatVal === 'commas' || numberFormatVal === 'periods' ? numberFormatVal : 'system'
      );
    } catch (err) {
      console.error('Failed to load word count settings:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const setShowFolderWordCount = useCallback(async (value: boolean): Promise<void> => {
    setShowFolderWordCountState(value);

    if (!isElectron()) return;

    try {
      await window.electronAPI.appState.set('wordCountShowFolderCount', value ? 'true' : 'false');
    } catch (err) {
      console.error('Failed to save word count show folder count setting:', err);
    }
  }, []);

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

  const setShowReadingTime = useCallback(async (value: boolean): Promise<void> => {
    setShowReadingTimeState(value);

    if (!isElectron()) return;

    try {
      await window.electronAPI.appState.set('wordCountShowReadingTime', value ? 'true' : 'false');
    } catch (err) {
      console.error('Failed to save word count show reading time setting:', err);
    }
  }, []);

  const setWpm = useCallback(async (value: number): Promise<void> => {
    setWpmState(value);

    if (!isElectron()) return;

    try {
      await window.electronAPI.appState.set('wordCountWpm', String(value));
    } catch (err) {
      console.error('Failed to save word count wpm setting:', err);
    }
  }, []);

  const setNumberFormat = useCallback(async (value: NumberFormat): Promise<void> => {
    setNumberFormatState(value);

    if (!isElectron()) return;

    try {
      await window.electronAPI.appState.set('wordCountNumberFormat', value);
    } catch (err) {
      console.error('Failed to save word count number format setting:', err);
    }
  }, []);

  return (
    <WordCountSettingsContext.Provider
      value={{
        showWordCount,
        showFolderWordCount,
        includeSubfolders,
        showReadingTime,
        wpm,
        numberFormat,
        setShowWordCount,
        setShowFolderWordCount,
        setIncludeSubfolders,
        setShowReadingTime,
        setWpm,
        setNumberFormat,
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
