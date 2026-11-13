/**
 * RemoteCliInstallDialog Tests
 *
 * Covers form validation (host required, Install disabled until filled) and the
 * live-streaming progress panel driven by remoteCliInstall.onProgress.
 */

import { render, screen, within, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { RemoteCliInstallDialog } from '../RemoteCliInstallDialog';

type ProgressCallback = (progress: { line: string; error?: boolean }) => void;

let progressCallback: ProgressCallback | null = null;

const mockElectronAPI = {
  remoteCliInstall: {
    install: jest.fn(),
    onProgress: jest.fn((cb: ProgressCallback) => {
      progressCallback = cb;
      return () => {
        progressCallback = null;
      };
    }),
  },
};

describe('RemoteCliInstallDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    progressCallback = null;
    Object.defineProperty(window, 'electronAPI', {
      value: mockElectronAPI,
      writable: true,
    });
  });

  it('disables Install until a remote host is entered', () => {
    render(<RemoteCliInstallDialog open={true} onClose={jest.fn()} />);

    expect(screen.getByRole('button', { name: /install/i })).toBeDisabled();

    fireEvent.change(screen.getByRole('textbox', { name: /remote host/i }), {
      target: { value: 'host.example.com' },
    });

    expect(screen.getByRole('button', { name: /install/i })).toBeEnabled();
  });

  it('every field has a real accessible name, not just a placeholder', () => {
    render(<RemoteCliInstallDialog open={true} onClose={jest.fn()} />);

    expect(screen.getByRole('textbox', { name: /remote host/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /ssh options/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /repository root/i })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /force/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /close/i })).toBeInTheDocument();
  });

  it('calls remoteCliInstall.install with the entered host, ssh options, repo root, and force', async () => {
    mockElectronAPI.remoteCliInstall.install.mockResolvedValue({ success: true });

    render(<RemoteCliInstallDialog open={true} onClose={jest.fn()} />);

    fireEvent.change(screen.getByRole('textbox', { name: /remote host/i }), {
      target: { value: 'host.example.com' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /ssh options/i }), {
      target: { value: '-p 2222' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /repository root/i }), {
      target: { value: '/repo' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /force/i }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /install/i }));
    });

    expect(mockElectronAPI.remoteCliInstall.install).toHaveBeenCalledWith({
      sshHost: 'host.example.com',
      sshOpts: ['-p', '2222'],
      repoRoot: '/repo',
      force: true,
    });
  });

  it('omits optional fields from the request when left blank', async () => {
    mockElectronAPI.remoteCliInstall.install.mockResolvedValue({ success: true });

    render(<RemoteCliInstallDialog open={true} onClose={jest.fn()} />);

    fireEvent.change(screen.getByRole('textbox', { name: /remote host/i }), {
      target: { value: 'host.example.com' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /install/i }));
    });

    expect(mockElectronAPI.remoteCliInstall.install).toHaveBeenCalledWith({
      sshHost: 'host.example.com',
    });
  });

  it('streams progress lines into the visible log panel as they arrive', async () => {
    mockElectronAPI.remoteCliInstall.install.mockReturnValue(new Promise(() => {}));

    render(<RemoteCliInstallDialog open={true} onClose={jest.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: /remote host/i }), {
      target: { value: 'host.example.com' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /install/i }));
    });

    await waitFor(() => {
      expect(progressCallback).not.toBeNull();
    });

    act(() => {
      progressCallback?.({ line: 'Checking for existing notecove on host…' });
    });

    expect(
      within(screen.getByTestId('remote-cli-install-log')).getByText(
        'Checking for existing notecove on host…'
      )
    ).toBeInTheDocument();
  });

  it('shows a success message once the install resolves successfully', async () => {
    mockElectronAPI.remoteCliInstall.install.mockResolvedValue({ success: true });

    render(<RemoteCliInstallDialog open={true} onClose={jest.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: /remote host/i }), {
      target: { value: 'host.example.com' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /install/i }));
    });

    await waitFor(() => {
      expect(
        within(screen.getByTestId('remote-cli-install-result')).getByText(/install complete/i)
      ).toBeInTheDocument();
    });
  });

  it('shows the error message once the install resolves with failure', async () => {
    mockElectronAPI.remoteCliInstall.install.mockResolvedValue({
      success: false,
      error: 'ssh: connection refused',
    });

    render(<RemoteCliInstallDialog open={true} onClose={jest.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: /remote host/i }), {
      target: { value: 'host.example.com' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /install/i }));
    });

    await waitFor(() => {
      expect(
        within(screen.getByTestId('remote-cli-install-result')).getByText('ssh: connection refused')
      ).toBeInTheDocument();
    });
  });
});
