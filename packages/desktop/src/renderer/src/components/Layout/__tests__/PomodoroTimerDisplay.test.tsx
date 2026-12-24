/**
 * PomodoroTimerDisplay Component Tests
 *
 * TDD: These tests verify that the timer widget hides itself when
 * pomodoroEnabled is false in the PomodoroSettingsContext.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { PomodoroTimerDisplay } from '../PomodoroTimerDisplay';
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
  phase: 'work' as const,
  timerState: 'idle' as const,
  secondsRemaining: 1500,
  totalSeconds: 1500,
  liveWordCount: 0,
  sdId: null,
  onStart: jest.fn(),
  onPause: jest.fn(),
  onResume: jest.fn(),
  onNextPhase: jest.fn(),
  onReset: jest.fn(),
};

function renderWithContext(pomodoroEnabled: boolean) {
  const contextValue = { ...defaultContextValue, pomodoroEnabled };
  return render(
    <PomodoroSettingsContext.Provider value={contextValue}>
      <PomodoroTimerDisplay {...defaultProps} />
    </PomodoroSettingsContext.Provider>
  );
}

describe('PomodoroTimerDisplay', () => {
  describe('when pomodoroEnabled is false', () => {
    it('renders nothing', () => {
      const { container } = renderWithContext(false);
      expect(container.firstChild).toBeNull();
    });
  });

  describe('when pomodoroEnabled is true', () => {
    it('renders the timer button', () => {
      renderWithContext(true);
      expect(screen.getByRole('button')).toBeInTheDocument();
    });
  });

  describe('chip pulse animation', () => {
    function renderWithPulseSettings(
      timerState: 'idle' | 'running' | 'paused' | 'completed',
      pomodoroChipPulseEnabled: boolean
    ) {
      const contextValue = {
        ...defaultContextValue,
        pomodoroChipPulseEnabled,
      };
      const props = {
        ...defaultProps,
        timerState,
        secondsRemaining: 0,
      };
      return render(
        <PomodoroSettingsContext.Provider value={contextValue}>
          <PomodoroTimerDisplay {...props} />
        </PomodoroSettingsContext.Provider>
      );
    }

    it('sets data-pulsing when timerState is completed and pomodoroChipPulseEnabled is true', () => {
      renderWithPulseSettings('completed', true);
      const button = screen.getByRole('button');
      expect(button).toHaveAttribute('data-pulsing', 'true');
    });

    it('does not set data-pulsing when timerState is completed but pomodoroChipPulseEnabled is false', () => {
      renderWithPulseSettings('completed', false);
      const button = screen.getByRole('button');
      expect(button).not.toHaveAttribute('data-pulsing', 'true');
    });

    it('does not set data-pulsing when timerState is running even if pomodoroChipPulseEnabled is true', () => {
      renderWithPulseSettings('running', true);
      const button = screen.getByRole('button');
      expect(button).not.toHaveAttribute('data-pulsing', 'true');
    });
  });
});
