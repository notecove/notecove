/**
 * ManageRemoteInstallsDialog Tests
 *
 * Covers listing the Phase 4 registry on open, per-row Upgrade/Remove actions
 * (Upgrade reusing the Phase 5/6 progress channel matching the entry's kind), and
 * accessible row labeling for the entries table.
 */

import { render, screen, within, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ManageRemoteInstallsDialog } from '../ManageRemoteInstallsDialog';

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
    list: jest.fn(),
    upgrade: jest.fn(),
    remove: jest.fn(),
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

describe('ManageRemoteInstallsDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    cliProgressCallback = null;
    headlessProgressCallback = null;
    mockElectronAPI.remoteInstallManagement.list.mockResolvedValue({
      installs: [cliInstall, headlessInstall],
    });
    Object.defineProperty(window, 'electronAPI', {
      value: mockElectronAPI,
      writable: true,
    });
  });

  it('lists the registry entries on open, with host/kind/profile/version columns', async () => {
    render(<ManageRemoteInstallsDialog open={true} onClose={jest.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole('row', { name: /cli-host\.example\.com/ })).toBeInTheDocument();
    });

    const cliRow = screen.getByRole('row', { name: /cli-host\.example\.com/ });
    expect(within(cliRow).getByText('cli')).toBeInTheDocument();
    expect(within(cliRow).getByText('1.2.3')).toBeInTheDocument();

    const headlessRow = screen.getByRole('row', { name: /headless-host\.example\.com/ });
    expect(within(headlessRow).getByText('headless')).toBeInTheDocument();
    expect(within(headlessRow).getByText(/work/)).toBeInTheDocument();
    expect(within(headlessRow).getByText('4.5.6')).toBeInTheDocument();
  });

  it('shows an empty-state message when the registry has no entries', async () => {
    mockElectronAPI.remoteInstallManagement.list.mockResolvedValue({ installs: [] });

    await act(async () => {
      render(<ManageRemoteInstallsDialog open={true} onClose={jest.fn()} />);
    });

    expect(screen.getByText(/no remote installs/i)).toBeInTheDocument();
  });

  it('exposes a distinct, keyboard-operable Upgrade and Remove button per row, accessibly naming the host', async () => {
    render(<ManageRemoteInstallsDialog open={true} onClose={jest.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole('row', { name: /cli-host\.example\.com/ })).toBeInTheDocument();
    });

    expect(
      screen.getByRole('button', { name: /upgrade.*cli-host\.example\.com/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /remove.*cli-host\.example\.com/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /upgrade.*headless-host\.example\.com/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /remove.*headless-host\.example\.com/i })
    ).toBeInTheDocument();
  });

  it('upgrading a cli entry streams progress from remoteCliInstall.onProgress, not remoteHeadlessInstall', async () => {
    mockElectronAPI.remoteInstallManagement.upgrade.mockReturnValue(new Promise(() => {}));

    render(<ManageRemoteInstallsDialog open={true} onClose={jest.fn()} />);
    await waitFor(() => {
      expect(screen.getByRole('row', { name: /cli-host\.example\.com/ })).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /upgrade.*cli-host\.example\.com/i }));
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
      within(screen.getByTestId('manage-remote-installs-log')).getByText(
        'Checking for existing notecove on host…'
      )
    ).toBeInTheDocument();
  });

  it('upgrading a headless entry streams progress from remoteHeadlessInstall.onProgress', async () => {
    mockElectronAPI.remoteInstallManagement.upgrade.mockReturnValue(new Promise(() => {}));

    render(<ManageRemoteInstallsDialog open={true} onClose={jest.fn()} />);
    await waitFor(() => {
      expect(screen.getByRole('row', { name: /headless-host\.example\.com/ })).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /upgrade.*headless-host\.example\.com/i })
      );
    });

    expect(mockElectronAPI.remoteInstallManagement.upgrade).toHaveBeenCalledWith('headless-1');
    await waitFor(() => {
      expect(headlessProgressCallback).not.toBeNull();
    });
  });

  it('on upgrade success, re-fetches the list to reflect the updated version', async () => {
    mockElectronAPI.remoteInstallManagement.upgrade.mockResolvedValue({ success: true });

    render(<ManageRemoteInstallsDialog open={true} onClose={jest.fn()} />);
    await waitFor(() => {
      expect(screen.getByRole('row', { name: /cli-host\.example\.com/ })).toBeInTheDocument();
    });
    mockElectronAPI.remoteInstallManagement.list.mockClear();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /upgrade.*cli-host\.example\.com/i }));
    });

    await waitFor(() => {
      expect(mockElectronAPI.remoteInstallManagement.list).toHaveBeenCalled();
    });
  });

  it('removing an entry calls remove with its id and re-fetches the list', async () => {
    mockElectronAPI.remoteInstallManagement.remove.mockResolvedValue({ success: true });

    render(<ManageRemoteInstallsDialog open={true} onClose={jest.fn()} />);
    await waitFor(() => {
      expect(screen.getByRole('row', { name: /cli-host\.example\.com/ })).toBeInTheDocument();
    });
    mockElectronAPI.remoteInstallManagement.list.mockClear();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /remove.*cli-host\.example\.com/i }));
    });

    expect(mockElectronAPI.remoteInstallManagement.remove).toHaveBeenCalledWith('cli-1');
    await waitFor(() => {
      expect(mockElectronAPI.remoteInstallManagement.list).toHaveBeenCalled();
    });
  });

  it('has an accessible dialog title', async () => {
    await act(async () => {
      render(<ManageRemoteInstallsDialog open={true} onClose={jest.fn()} />);
    });
    expect(screen.getByRole('dialog', { name: 'Manage Remote Installs' })).toBeInTheDocument();
  });
});
