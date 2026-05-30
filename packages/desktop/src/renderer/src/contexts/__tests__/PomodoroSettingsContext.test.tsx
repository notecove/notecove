/**
 * Tests for PomodoroSettingsContext — notification settings
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { PomodoroSettingsProvider, usePomodoroSettings } from '../PomodoroSettingsContext';

const mockElectronAPI = {
  appState: {
    get: jest.fn(),
    set: jest.fn().mockResolvedValue(undefined),
  },
};

beforeAll(() => {
  (window as any).electronAPI = mockElectronAPI;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockElectronAPI.appState.get.mockResolvedValue(null);
});

function NotificationConsumer() {
  const {
    pomodoroSoundEnabled,
    pomodoroOsNotificationEnabled,
    pomodoroChipPulseEnabled,
    isLoading,
  } = usePomodoroSettings();
  return (
    <div>
      <span data-testid="sound">{String(pomodoroSoundEnabled)}</span>
      <span data-testid="osNotif">{String(pomodoroOsNotificationEnabled)}</span>
      <span data-testid="chipPulse">{String(pomodoroChipPulseEnabled)}</span>
      <span data-testid="isLoading">{String(isLoading)}</span>
    </div>
  );
}

describe('PomodoroSettingsContext — notification settings', () => {
  describe('defaults', () => {
    it('defaults pomodoroSoundEnabled to false when not set', async () => {
      render(
        <PomodoroSettingsProvider>
          <NotificationConsumer />
        </PomodoroSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('sound')).toHaveTextContent('false');
    });

    it('defaults pomodoroOsNotificationEnabled to false when not set', async () => {
      render(
        <PomodoroSettingsProvider>
          <NotificationConsumer />
        </PomodoroSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('osNotif')).toHaveTextContent('false');
    });

    it('defaults pomodoroChipPulseEnabled to false when not set', async () => {
      render(
        <PomodoroSettingsProvider>
          <NotificationConsumer />
        </PomodoroSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('chipPulse')).toHaveTextContent('false');
    });
  });

  describe('loading from storage', () => {
    it('loads pomodoroSoundEnabled=true from storage', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'pomodoroSoundEnabled') return Promise.resolve('true');
        return Promise.resolve(null);
      });

      render(
        <PomodoroSettingsProvider>
          <NotificationConsumer />
        </PomodoroSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('sound')).toHaveTextContent('true');
    });

    it('loads pomodoroOsNotificationEnabled=true from storage', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'pomodoroOsNotificationEnabled') return Promise.resolve('true');
        return Promise.resolve(null);
      });

      render(
        <PomodoroSettingsProvider>
          <NotificationConsumer />
        </PomodoroSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('osNotif')).toHaveTextContent('true');
    });

    it('loads pomodoroChipPulseEnabled=true from storage', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'pomodoroChipPulseEnabled') return Promise.resolve('true');
        return Promise.resolve(null);
      });

      render(
        <PomodoroSettingsProvider>
          <NotificationConsumer />
        </PomodoroSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('chipPulse')).toHaveTextContent('true');
    });
  });

  describe('setters', () => {
    it('saves pomodoroSoundEnabled to storage', async () => {
      function SetterTest() {
        const { setPomodoroSoundEnabled } = usePomodoroSettings();
        return <button onClick={() => void setPomodoroSoundEnabled(true)}>Toggle</button>;
      }

      render(
        <PomodoroSettingsProvider>
          <SetterTest />
        </PomodoroSettingsProvider>
      );

      await waitFor(() => expect(mockElectronAPI.appState.get).toHaveBeenCalled());
      screen.getByText('Toggle').click();

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('pomodoroSoundEnabled', 'true');
      });
    });

    it('saves pomodoroOsNotificationEnabled to storage', async () => {
      function SetterTest() {
        const { setPomodoroOsNotificationEnabled } = usePomodoroSettings();
        return <button onClick={() => void setPomodoroOsNotificationEnabled(true)}>Toggle</button>;
      }

      render(
        <PomodoroSettingsProvider>
          <SetterTest />
        </PomodoroSettingsProvider>
      );

      await waitFor(() => expect(mockElectronAPI.appState.get).toHaveBeenCalled());
      screen.getByText('Toggle').click();

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith(
          'pomodoroOsNotificationEnabled',
          'true'
        );
      });
    });

    it('saves pomodoroChipPulseEnabled to storage', async () => {
      function SetterTest() {
        const { setPomodoroChipPulseEnabled } = usePomodoroSettings();
        return <button onClick={() => void setPomodoroChipPulseEnabled(true)}>Toggle</button>;
      }

      render(
        <PomodoroSettingsProvider>
          <SetterTest />
        </PomodoroSettingsProvider>
      );

      await waitFor(() => expect(mockElectronAPI.appState.get).toHaveBeenCalled());
      screen.getByText('Toggle').click();

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith(
          'pomodoroChipPulseEnabled',
          'true'
        );
      });
    });
  });
});
