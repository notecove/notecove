/**
 * PomodoroTimerNotification Component Tests
 *
 * TDD: These tests verify that the notification hides itself when
 * pomodoroEnabled is false in the PomodoroSettingsContext.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { PomodoroTimerNotification } from '../PomodoroTimerNotification';
import {
  PomodoroSettingsContext,
  type PomodoroSettingsContextValue,
} from '../../../contexts/PomodoroSettingsContext';

const defaultContextValue: PomodoroSettingsContextValue = {
  pomodoroEnabled: true,
  workDuration: 25,
  shortBreakDuration: 5,
  longBreakDuration: 15,
  pomodoroSoundEnabled: false,
  pomodoroOsNotificationEnabled: false,
  pomodoroChipPulseEnabled: false,
  setPomodoroEnabled: jest.fn().mockResolvedValue(undefined),
  setWorkDuration: jest.fn().mockResolvedValue(undefined),
  setShortBreakDuration: jest.fn().mockResolvedValue(undefined),
  setLongBreakDuration: jest.fn().mockResolvedValue(undefined),
  setPomodoroSoundEnabled: jest.fn().mockResolvedValue(undefined),
  setPomodoroOsNotificationEnabled: jest.fn().mockResolvedValue(undefined),
  setPomodoroChipPulseEnabled: jest.fn().mockResolvedValue(undefined),
  isLoading: false,
};

const defaultProps = {
  open: true,
  phase: 'work' as const,
  wordsTyped: 0,
  onClose: jest.fn(),
};

function renderWithContext(pomodoroEnabled: boolean) {
  const contextValue = { ...defaultContextValue, pomodoroEnabled };
  return render(
    <PomodoroSettingsContext.Provider value={contextValue}>
      <PomodoroTimerNotification {...defaultProps} />
    </PomodoroSettingsContext.Provider>
  );
}

describe('PomodoroTimerNotification', () => {
  describe('when pomodoroEnabled is false', () => {
    it('renders nothing even when open is true', () => {
      const { container } = renderWithContext(false);
      expect(container.firstChild).toBeNull();
    });
  });

  describe('when pomodoroEnabled is true', () => {
    it('renders the notification when open', () => {
      renderWithContext(true);
      expect(screen.getByText('Work session complete!')).toBeInTheDocument();
    });
  });
});
