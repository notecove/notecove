/**
 * PomodoroSettings Component Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { PomodoroSettings } from '../PomodoroSettings';
import {
  PomodoroSettingsContext,
  type PomodoroSettingsContextValue,
} from '../../../contexts/PomodoroSettingsContext';

const mockSetPomodoroSoundEnabled = jest.fn().mockResolvedValue(undefined);
const mockSetPomodoroOsNotificationEnabled = jest.fn().mockResolvedValue(undefined);
const mockSetPomodoroChipPulseEnabled = jest.fn().mockResolvedValue(undefined);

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
  setPomodoroSoundEnabled: mockSetPomodoroSoundEnabled,
  setPomodoroOsNotificationEnabled: mockSetPomodoroOsNotificationEnabled,
  setPomodoroChipPulseEnabled: mockSetPomodoroChipPulseEnabled,
  isLoading: false,
};

function renderWithContext(overrides: Partial<PomodoroSettingsContextValue> = {}) {
  const ctx = { ...defaultContextValue, ...overrides };
  return render(
    <PomodoroSettingsContext.Provider value={ctx}>
      <PomodoroSettings />
    </PomodoroSettingsContext.Provider>
  );
}

describe('PomodoroSettings — notification toggles', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the sound toggle', () => {
    renderWithContext();
    expect(screen.getByLabelText(/play sound/i)).toBeInTheDocument();
  });

  it('renders the OS notification toggle', () => {
    renderWithContext();
    expect(screen.getByLabelText(/system notification/i)).toBeInTheDocument();
  });

  it('renders the chip pulse toggle', () => {
    renderWithContext();
    expect(screen.getByLabelText(/flash timer/i)).toBeInTheDocument();
  });

  it('sound toggle reflects pomodoroSoundEnabled=false', () => {
    renderWithContext({ pomodoroSoundEnabled: false });
    const toggle = screen.getByLabelText(/play sound/i) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
  });

  it('sound toggle reflects pomodoroSoundEnabled=true', () => {
    renderWithContext({ pomodoroSoundEnabled: true });
    const toggle = screen.getByLabelText(/play sound/i) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
  });

  it('toggling sound calls setPomodoroSoundEnabled(true)', async () => {
    renderWithContext({ pomodoroSoundEnabled: false });
    fireEvent.click(screen.getByLabelText(/play sound/i));
    await waitFor(() => {
      expect(mockSetPomodoroSoundEnabled).toHaveBeenCalledWith(true);
    });
  });

  it('toggling OS notification calls setPomodoroOsNotificationEnabled(true)', async () => {
    renderWithContext({ pomodoroOsNotificationEnabled: false });
    fireEvent.click(screen.getByLabelText(/system notification/i));
    await waitFor(() => {
      expect(mockSetPomodoroOsNotificationEnabled).toHaveBeenCalledWith(true);
    });
  });

  it('toggling chip pulse calls setPomodoroChipPulseEnabled(true)', async () => {
    renderWithContext({ pomodoroChipPulseEnabled: false });
    fireEvent.click(screen.getByLabelText(/flash timer/i));
    await waitFor(() => {
      expect(mockSetPomodoroChipPulseEnabled).toHaveBeenCalledWith(true);
    });
  });
});
