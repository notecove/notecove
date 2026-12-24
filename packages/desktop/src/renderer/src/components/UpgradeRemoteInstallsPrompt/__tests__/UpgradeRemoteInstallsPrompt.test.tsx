/**
 * UpgradeRemoteInstallsPrompt Tests
 *
 * Covers listing the stale (out-of-date, non-snoozed) registry entries on open,
 * per-row "Upgrade Now" (reusing the Phase 5/6 progress channel matching the
 * entry's kind, same as ManageRemoteInstallsDialog) and "Remind Me Later"
 * (records a snooze and removes the row), auto-closing once no stale entries
 * remain, and accessible labeling.
 */

import { render, screen, within, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { UpgradeRemoteInstallsPrompt } from '../UpgradeRemoteInstallsPrompt';

type ProgressCallback = (progress: { line: string; error?: boolean }) => void;

let cliProgressCallback: ProgressCallback | null = null;
let headlessProgressCallback: ProgressCallback | null = null;

const cliInstall = {
  id: 'cli-1',
  sshHost: 'cli-host.example.com',
  kind: 'cli' as const,
  lastDeployedVersion: '1.2.3',
  lastDeployedAt: new Date('2026-01-01T00:00:00Z').getTime(),
};

const headlessInstall = {
  id: 'headless-1',
  sshHost: 'headless-host.example.com',
  kind: 'headless' as const,
  profile: { name: 'work' },
  lastDeployedVersion: '4.5.6',
  lastDeployedAt: new Date('2026-02-01T00:00:00Z').getTime(),
};

const mockElectronAPI = {
  remoteInstallManagement: {
    getStale: jest.fn(),
    upgrade: jest.fn(),
    snooze: jest.fn(),
  },
  remoteCliInstall: {
    onProgress: jest.fn((cb: ProgressCallback) => {
      cliProgressCallback = cb;
      return () => {
        cliProgressCallback = null;
      };
    }),
  },
  remoteHeadlessInstall: {
    onProgress: jest.fn((cb: ProgressCallback) => {
      headlessProgressCallback = cb;
      return () => {
        headlessProgressCallback = null;
      };
    }),
  },
};

describe('UpgradeRemoteInstallsPrompt', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    cliProgressCallback = null;
    headlessProgressCallback = null;
    mockElectronAPI.remoteInstallManagement.getStale.mockResolvedValue({
      installs: [cliInstall, headlessInstall],
    });
    Object.defineProperty(window, 'electronAPI', {
      value: mockElectronAPI,
      writable: true,
    });
  });

  it('lists the stale registry entries on open, with host/version columns', async () => {
    render(<UpgradeRemoteInstallsPrompt open={true} onClose={jest.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole('row', { name: /cli-host\.example\.com/ })).toBeInTheDocument();
    });

    const cliRow = screen.getByRole('row', { name: /cli-host\.example\.com/ });
    expect(within(cliRow).getByText('1.2.3')).toBeInTheDocument();

    const headlessRow = screen.getByRole('row', { name: /headless-host\.example\.com/ });
    expect(within(headlessRow).getByText('4.5.6')).toBeInTheDocument();
  });

  it('closes immediately when there are no stale entries to show', async () => {
    mockElectronAPI.remoteInstallManagement.getStale.mockResolvedValue({ installs: [] });
    const onClose = jest.fn();

    await act(async () => {
      render(<UpgradeRemoteInstallsPrompt open={true} onClose={onClose} />);
    });

    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('exposes a distinct, keyboard-operable Upgrade Now and Remind Me Later button per row', async () => {
    render(<UpgradeRemoteInstallsPrompt open={true} onClose={jest.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole('row', { name: /cli-host\.example\.com/ })).toBeInTheDocument();
    });

    expect(
      screen.getByRole('button', { name: /upgrade now.*cli-host\.example\.com/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /remind me later.*cli-host\.example\.com/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /upgrade now.*headless-host\.example\.com/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /remind me later.*headless-host\.example\.com/i })
    ).toBeInTheDocument();
  });

  it('upgrading a cli entry streams progress from remoteCliInstall.onProgress, not remoteHeadlessInstall', async () => {
    mockElectronAPI.remoteInstallManagement.upgrade.mockReturnValue(new Promise(() => {}));

    render(<UpgradeRemoteInstallsPrompt open={true} onClose={jest.fn()} />);
    await waitFor(() => {
      expect(screen.getByRole('row', { name: /cli-host\.example\.com/ })).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /upgrade now.*cli-host\.example\.com/i }));
    });

    expect(mockElectronAPI.remoteInstallManagement.upgrade).toHaveBeenCalledWith('cli-1');

    await waitFor(() => {
      expect(cliProgressCallback).not.toBeNull();
    });
    expect(headlessProgressCallback).toBeNull();

    act(() => {
      cliProgressCallback?.({ line: 'Checking for existing notecove on host…' });
    });

    expect(
      within(screen.getByTestId('upgrade-remote-installs-log')).getByText(
        'Checking for existing notecove on host…'
      )
    ).toBeInTheDocument();
  });

  it('on successful upgrade, removes that row and auto-closes once no stale entries remain', async () => {
    mockElectronAPI.remoteInstallManagement.getStale.mockResolvedValue({ installs: [cliInstall] });
    mockElectronAPI.remoteInstallManagement.upgrade.mockResolvedValue({ success: true });
    const onClose = jest.fn();

    render(<UpgradeRemoteInstallsPrompt open={true} onClose={onClose} />);
    await waitFor(() => {
      expect(screen.getByRole('row', { name: /cli-host\.example\.com/ })).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /upgrade now.*cli-host\.example\.com/i }));
    });

    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('"Remind Me Later" records a snooze, removes that row, and auto-closes once no stale entries remain', async () => {
    mockElectronAPI.remoteInstallManagement.getStale.mockResolvedValue({ installs: [cliInstall] });
    mockElectronAPI.remoteInstallManagement.snooze.mockResolvedValue({ success: true });
    const onClose = jest.fn();

    render(<UpgradeRemoteInstallsPrompt open={true} onClose={onClose} />);
    await waitFor(() => {
      expect(screen.getByRole('row', { name: /cli-host\.example\.com/ })).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /remind me later.*cli-host\.example\.com/i })
      );
    });

    expect(mockElectronAPI.remoteInstallManagement.snooze).toHaveBeenCalledWith('cli-1');
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('has an accessible dialog title', async () => {
    await act(async () => {
      render(<UpgradeRemoteInstallsPrompt open={true} onClose={jest.fn()} />);
    });
    expect(screen.getByRole('dialog', { name: /remote install.*upgrade/i })).toBeInTheDocument();
  });
});
