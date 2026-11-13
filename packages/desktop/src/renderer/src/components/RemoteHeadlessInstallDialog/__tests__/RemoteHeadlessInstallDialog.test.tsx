/**
 * RemoteHeadlessInstallDialog Tests
 *
 * Covers form validation (host required, Install disabled until filled), profile
 * targeting (by name vs. by id), and the live-streaming progress panel driven by
 * remoteHeadlessInstall.onProgress.
 */

import { render, screen, within, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { RemoteHeadlessInstallDialog } from '../RemoteHeadlessInstallDialog';

type ProgressCallback = (progress: { line: string; error?: boolean }) => void;

let progressCallback: ProgressCallback | null = null;

const mockElectronAPI = {
  remoteHeadlessInstall: {
    install: jest.fn(),
    onProgress: jest.fn((cb: ProgressCallback) => {
      progressCallback = cb;
      return () => {
        progressCallback = null;
      };
    }),
  },
};

describe('RemoteHeadlessInstallDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    progressCallback = null;
    Object.defineProperty(window, 'electronAPI', {
      value: mockElectronAPI,
      writable: true,
    });
  });

  it('disables Install until a remote host is entered', () => {
    render(<RemoteHeadlessInstallDialog open={true} onClose={jest.fn()} />);

    expect(screen.getByRole('button', { name: /install/i })).toBeDisabled();

    fireEvent.change(screen.getByRole('textbox', { name: /remote host/i }), {
      target: { value: 'host.example.com' },
    });

    expect(screen.getByRole('button', { name: /install/i })).toBeEnabled();
  });

  it('every field has a real accessible name, not just a placeholder', () => {
    render(<RemoteHeadlessInstallDialog open={true} onClose={jest.fn()} />);

    expect(screen.getByRole('textbox', { name: /remote host/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /ssh options/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /repository root/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /by name/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /by id/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /profile name/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /close/i })).toBeInTheDocument();
  });

  it('defaults to targeting a profile by name, and omits profile from the request when left blank', async () => {
    mockElectronAPI.remoteHeadlessInstall.install.mockResolvedValue({ success: true });

    render(<RemoteHeadlessInstallDialog open={true} onClose={jest.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: /remote host/i }), {
      target: { value: 'host.example.com' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /install/i }));
    });

    expect(mockElectronAPI.remoteHeadlessInstall.install).toHaveBeenCalledWith({
      sshHost: 'host.example.com',
    });
  });

  it('calls install with sshHost/sshOpts/repoRoot/profile when targeting by name', async () => {
    mockElectronAPI.remoteHeadlessInstall.install.mockResolvedValue({ success: true });

    render(<RemoteHeadlessInstallDialog open={true} onClose={jest.fn()} />);

    fireEvent.change(screen.getByRole('textbox', { name: /remote host/i }), {
      target: { value: 'host.example.com' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /ssh options/i }), {
      target: { value: '-p 2222' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /repository root/i }), {
      target: { value: '/repo' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /profile name/i }), {
      target: { value: 'work' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /install/i }));
    });

    expect(mockElectronAPI.remoteHeadlessInstall.install).toHaveBeenCalledWith({
      sshHost: 'host.example.com',
      sshOpts: ['-p', '2222'],
      repoRoot: '/repo',
      profile: 'work',
    });
  });

  it('switches to a Profile ID field and sends profileId when targeting by id', async () => {
    mockElectronAPI.remoteHeadlessInstall.install.mockResolvedValue({ success: true });

    render(<RemoteHeadlessInstallDialog open={true} onClose={jest.fn()} />);

    fireEvent.change(screen.getByRole('textbox', { name: /remote host/i }), {
      target: { value: 'host.example.com' },
    });
    fireEvent.click(screen.getByRole('radio', { name: /by id/i }));

    expect(screen.queryByRole('textbox', { name: /profile name/i })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: /profile id/i }), {
      target: { value: 'profile-123' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /install/i }));
    });

    expect(mockElectronAPI.remoteHeadlessInstall.install).toHaveBeenCalledWith({
      sshHost: 'host.example.com',
      profileId: 'profile-123',
    });
  });

  it('streams progress lines into the visible log panel as they arrive, including a profile mismatch warning', async () => {
    mockElectronAPI.remoteHeadlessInstall.install.mockReturnValue(new Promise(() => {}));

    render(<RemoteHeadlessInstallDialog open={true} onClose={jest.fn()} />);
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
      progressCallback?.({
        line: "Profile 'default' not found among existing profiles [work]; creating a new profile 'default'. If you meant to target an existing profile, use --profile-id.",
      });
    });

    expect(
      within(screen.getByTestId('remote-headless-install-log')).getByText(
        /not found among existing profiles/
      )
    ).toBeInTheDocument();
  });

  it('shows a success message once the install resolves successfully', async () => {
    mockElectronAPI.remoteHeadlessInstall.install.mockResolvedValue({ success: true });

    render(<RemoteHeadlessInstallDialog open={true} onClose={jest.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: /remote host/i }), {
      target: { value: 'host.example.com' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /install/i }));
    });

    await waitFor(() => {
      expect(
        within(screen.getByTestId('remote-headless-install-result')).getByText(/install complete/i)
      ).toBeInTheDocument();
    });
  });

  it('shows the error message once the install resolves with failure', async () => {
    mockElectronAPI.remoteHeadlessInstall.install.mockResolvedValue({
      success: false,
      error: 'SSH command failed (exit 255): echo ok',
    });

    render(<RemoteHeadlessInstallDialog open={true} onClose={jest.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: /remote host/i }), {
      target: { value: 'host.example.com' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /install/i }));
    });

    await waitFor(() => {
      expect(
        within(screen.getByTestId('remote-headless-install-result')).getByText(
          'SSH command failed (exit 255): echo ok'
        )
      ).toBeInTheDocument();
    });
  });
});
