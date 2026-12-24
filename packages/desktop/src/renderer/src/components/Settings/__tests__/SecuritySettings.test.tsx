/**
 * SecuritySettings: auto-lock of password-protected encrypted storage spaces.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SecuritySettings } from '../SecuritySettings';

const api = { appState: { get: jest.fn(), set: jest.fn() } };

beforeAll(() => {
  (global as any).window.electronAPI = api;
});

beforeEach(() => {
  jest.clearAllMocks();
  api.appState.get.mockResolvedValue(null);
  api.appState.set.mockResolvedValue(undefined);
});

it('shows Off by default', async () => {
  render(<SecuritySettings />);
  await waitFor(() => {
    expect(api.appState.get).toHaveBeenCalledWith('autoLockMinutes');
  });
  expect(screen.getByRole('combobox')).toHaveTextContent('Off');
});

it('shows the stored value', async () => {
  api.appState.get.mockResolvedValue('15');
  render(<SecuritySettings />);
  await waitFor(() => {
    expect(screen.getByRole('combobox')).toHaveTextContent('15 minutes');
  });
});

it('shows a value set elsewhere (for example from the CLI)', async () => {
  api.appState.get.mockResolvedValue('7');
  render(<SecuritySettings />);
  await waitFor(() => {
    expect(screen.getByRole('combobox')).toHaveTextContent('7 minutes');
  });
});

it('saves the chosen value', async () => {
  render(<SecuritySettings />);
  await waitFor(() => {
    expect(api.appState.get).toHaveBeenCalled();
  });
  fireEvent.mouseDown(screen.getByRole('combobox'));
  fireEvent.click(await screen.findByRole('option', { name: '30 minutes' }));
  await waitFor(() => {
    expect(api.appState.set).toHaveBeenCalledWith('autoLockMinutes', '30');
  });
});

it('explains that only password-protected spaces are locked', async () => {
  render(<SecuritySettings />);
  expect(screen.getByText(/only.*password/i)).toBeInTheDocument();
});
