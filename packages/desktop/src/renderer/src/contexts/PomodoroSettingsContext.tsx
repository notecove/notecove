/**
 * Pomodoro Settings Context
 *
 * Provides global access to Pomodoro timer settings:
 * - pomodoroEnabled: show/hide the timer widget (default true)
 * - workDuration: duration of a work phase in minutes (default 25)
 * - shortBreakDuration: duration of a short break in minutes (default 5)
 * - longBreakDuration: duration of a long break in minutes (default 15)
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { isElectron } from '../utils/platform';

export interface PomodoroSettingsContextValue {
  pomodoroEnabled: boolean;
  workDuration: number;
  shortBreakDuration: number;
  longBreakDuration: number;
  pomodoroSoundEnabled: boolean;
  pomodoroOsNotificationEnabled: boolean;
  pomodoroChipPulseEnabled: boolean;
  setPomodoroEnabled: (value: boolean) => Promise<void>;
  setWorkDuration: (value: number) => Promise<void>;
  setShortBreakDuration: (value: number) => Promise<void>;
  setLongBreakDuration: (value: number) => Promise<void>;
  setPomodoroSoundEnabled: (value: boolean) => Promise<void>;
  setPomodoroOsNotificationEnabled: (value: boolean) => Promise<void>;
  setPomodoroChipPulseEnabled: (value: boolean) => Promise<void>;
  isLoading: boolean;
}

export const PomodoroSettingsContext = createContext<PomodoroSettingsContextValue>({
  pomodoroEnabled: true,
  workDuration: 25,
  shortBreakDuration: 5,
  longBreakDuration: 15,
  pomodoroSoundEnabled: false,
  pomodoroOsNotificationEnabled: false,
  pomodoroChipPulseEnabled: false,
  setPomodoroEnabled: async () => {},
  setWorkDuration: async () => {},
  setShortBreakDuration: async () => {},
  setLongBreakDuration: async () => {},
  setPomodoroSoundEnabled: async () => {},
  setPomodoroOsNotificationEnabled: async () => {},
  setPomodoroChipPulseEnabled: async () => {},
  isLoading: true,
});

interface PomodoroSettingsProviderProps {
  children: React.ReactNode;
}

export const PomodoroSettingsProvider: React.FC<PomodoroSettingsProviderProps> = ({ children }) => {
  const [pomodoroEnabled, setPomodoroEnabledState] = useState(true);
  const [workDuration, setWorkDurationState] = useState(25);
  const [shortBreakDuration, setShortBreakDurationState] = useState(5);
  const [longBreakDuration, setLongBreakDurationState] = useState(15);
  const [pomodoroSoundEnabled, setPomodoroSoundEnabledState] = useState(false);
  const [pomodoroOsNotificationEnabled, setPomodoroOsNotificationEnabledState] = useState(false);
  const [pomodoroChipPulseEnabled, setPomodoroChipPulseEnabledState] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const loadSettings = useCallback(async (): Promise<void> => {
    if (!isElectron()) {
      setIsLoading(false);
      return;
    }

    try {
      const [enabledVal, workVal, shortVal, longVal, soundVal, osNotifVal, chipPulseVal] =
        await Promise.all([
          window.electronAPI.appState.get('pomodoroEnabled'),
          window.electronAPI.appState.get('pomodoroWorkDuration'),
          window.electronAPI.appState.get('pomodoroShortBreakDuration'),
          window.electronAPI.appState.get('pomodoroLongBreakDuration'),
          window.electronAPI.appState.get('pomodoroSoundEnabled'),
          window.electronAPI.appState.get('pomodoroOsNotificationEnabled'),
          window.electronAPI.appState.get('pomodoroChipPulseEnabled'),
        ]);

      // Default is enabled (null means not yet set → true)
      setPomodoroEnabledState(enabledVal !== 'false');
      setWorkDurationState(workVal !== null ? parseInt(workVal, 10) || 25 : 25);
      setShortBreakDurationState(shortVal !== null ? parseInt(shortVal, 10) || 5 : 5);
      setLongBreakDurationState(longVal !== null ? parseInt(longVal, 10) || 15 : 15);
      // Notification settings default to false (opt-in)
      setPomodoroSoundEnabledState(soundVal === 'true');
      setPomodoroOsNotificationEnabledState(osNotifVal === 'true');
      setPomodoroChipPulseEnabledState(chipPulseVal === 'true');
    } catch (err) {
      console.error('Failed to load Pomodoro settings:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const setPomodoroEnabled = useCallback(async (value: boolean): Promise<void> => {
    setPomodoroEnabledState(value);
    if (!isElectron()) return;
    try {
      await window.electronAPI.appState.set('pomodoroEnabled', value ? 'true' : 'false');
    } catch (err) {
      console.error('Failed to save Pomodoro enabled setting:', err);
    }
  }, []);

  const setWorkDuration = useCallback(async (value: number): Promise<void> => {
    setWorkDurationState(value);
    if (!isElectron()) return;
    try {
      await window.electronAPI.appState.set('pomodoroWorkDuration', String(value));
    } catch (err) {
      console.error('Failed to save Pomodoro work duration:', err);
    }
  }, []);

  const setShortBreakDuration = useCallback(async (value: number): Promise<void> => {
    setShortBreakDurationState(value);
    if (!isElectron()) return;
    try {
      await window.electronAPI.appState.set('pomodoroShortBreakDuration', String(value));
    } catch (err) {
      console.error('Failed to save Pomodoro short break duration:', err);
    }
  }, []);

  const setLongBreakDuration = useCallback(async (value: number): Promise<void> => {
    setLongBreakDurationState(value);
    if (!isElectron()) return;
    try {
      await window.electronAPI.appState.set('pomodoroLongBreakDuration', String(value));
    } catch (err) {
      console.error('Failed to save Pomodoro long break duration:', err);
    }
  }, []);

  const setPomodoroSoundEnabled = useCallback(async (value: boolean): Promise<void> => {
    setPomodoroSoundEnabledState(value);
    if (!isElectron()) return;
    try {
      await window.electronAPI.appState.set('pomodoroSoundEnabled', value ? 'true' : 'false');
    } catch (err) {
      console.error('Failed to save Pomodoro sound enabled:', err);
    }
  }, []);

  const setPomodoroOsNotificationEnabled = useCallback(async (value: boolean): Promise<void> => {
    setPomodoroOsNotificationEnabledState(value);
    if (!isElectron()) return;
    try {
      await window.electronAPI.appState.set(
        'pomodoroOsNotificationEnabled',
        value ? 'true' : 'false'
      );
    } catch (err) {
      console.error('Failed to save Pomodoro OS notification enabled:', err);
    }
  }, []);

  const setPomodoroChipPulseEnabled = useCallback(async (value: boolean): Promise<void> => {
    setPomodoroChipPulseEnabledState(value);
    if (!isElectron()) return;
    try {
      await window.electronAPI.appState.set('pomodoroChipPulseEnabled', value ? 'true' : 'false');
    } catch (err) {
      console.error('Failed to save Pomodoro chip pulse enabled:', err);
    }
  }, []);

  return (
    <PomodoroSettingsContext.Provider
      value={{
        pomodoroEnabled,
        workDuration,
        shortBreakDuration,
        longBreakDuration,
        pomodoroSoundEnabled,
        pomodoroOsNotificationEnabled,
        pomodoroChipPulseEnabled,
        setPomodoroEnabled,
        setWorkDuration,
        setShortBreakDuration,
        setLongBreakDuration,
        setPomodoroSoundEnabled,
        setPomodoroOsNotificationEnabled,
        setPomodoroChipPulseEnabled,
        isLoading,
      }}
    >
      {children}
    </PomodoroSettingsContext.Provider>
  );
};

/**
 * Hook to access Pomodoro timer settings
 */
export function usePomodoroSettings(): PomodoroSettingsContextValue {
  return useContext(PomodoroSettingsContext);
}
