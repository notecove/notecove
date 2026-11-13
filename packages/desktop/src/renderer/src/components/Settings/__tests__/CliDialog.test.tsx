/**
 * CliDialog Component Tests
 *
 * Covers two bugs in the CLI install dialog:
 * 1. PATH advisory should always show (not conditionally based on unreliable Electron PATH check)
 * 2. Success message should show after clicking Install, not "already installed"
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CliDialog } from '../CliDialog';

// ---------------------------------------------------------------------------
// Mock window.electronAPI.cliIntegration
// ---------------------------------------------------------------------------

const mockGetStatus = jest.fn();
const mockInstall = jest.fn();
const mockUninstall = jest.fn();
const mockReinstall = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(window, 'electronAPI', {
    value: {
      cliIntegration: {
        getStatus: mockGetStatus,
        install: mockInstall,
        uninstall: mockUninstall,
        reinstall: mockReinstall,
      },
    },
    writable: true,
    configurable: true,
  });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const unixStatusNotInstalled = {
  platform: 'darwin',
  installed: false,
  cliPath: '/path/to/notecove',
  cliExists: true,
  version: '1.0.0',
  installPath: '/Users/test/.local/bin/notecove',
  localBinInPath: true, // PATH check says it IS in PATH
};

const unixStatusInstalled = {
  ...unixStatusNotInstalled,
  installed: true,
};

// ---------------------------------------------------------------------------
// Bug 1: PATH advisory always shows in install mode
// ---------------------------------------------------------------------------

describe('Bug 1: PATH advisory', () => {
  it('shows PATH advisory in install mode even when localBinInPath is true', async () => {
    mockGetStatus.mockResolvedValue(unixStatusNotInstalled); // localBinInPath: true

    render(<CliDialog open mode="install" onClose={jest.fn()} />);

    await waitFor(
      () => {
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      },
      { timeout: 5000 }
    );

    // Should always show the PATH advisory — text spans <code> children so check via role
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/ensure.*\.local\/bin.*\$PATH/i);
  });

  it('shows PATH advisory in status mode even when localBinInPath is true', async () => {
    mockGetStatus.mockResolvedValue(unixStatusInstalled); // localBinInPath: true

    render(<CliDialog open mode="status" onClose={jest.fn()} />);

    await waitFor(
      () => {
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      },
      { timeout: 5000 }
    );

    // Should always show the PATH advisory in status mode too
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/ensure.*\.local\/bin.*\$PATH/i);
  });
});

// ---------------------------------------------------------------------------
// Bug 2: Success message after install
// ---------------------------------------------------------------------------

describe('Bug 2: install success message', () => {
  it('shows success message (not "already installed") after clicking Install', async () => {
    // First call: not installed
    mockGetStatus.mockResolvedValueOnce(unixStatusNotInstalled);
    // After install, reload shows installed
    mockGetStatus.mockResolvedValueOnce(unixStatusInstalled);
    mockInstall.mockResolvedValue({ success: true });

    render(<CliDialog open mode="install" onClose={jest.fn()} />);

    // Wait for initial load
    await waitFor(
      () => {
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      },
      { timeout: 5000 }
    );

    // Click the Install button
    fireEvent.click(screen.getByRole('button', { name: /install/i }));

    // Should show success message, NOT "already installed"
    await waitFor(() => {
      const alerts = screen.getAllByRole('alert');
      const hasSuccess = alerts.some((el) => /installed successfully/i.test(el.textContent ?? ''));
      expect(hasSuccess).toBe(true);
      const hasAlreadyInstalled = alerts.some((el) =>
        /already installed/i.test(el.textContent ?? '')
      );
      expect(hasAlreadyInstalled).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------
// Bug 3: Success message after uninstall
// ---------------------------------------------------------------------------

describe('Bug 3: uninstall success message', () => {
  it('shows success message (not "not currently installed") after clicking Uninstall', async () => {
    // First call: installed
    mockGetStatus.mockResolvedValueOnce(unixStatusInstalled);
    // After uninstall, reload shows not installed
    mockGetStatus.mockResolvedValueOnce(unixStatusNotInstalled);
    mockUninstall.mockResolvedValue({ success: true });

    render(<CliDialog open mode="uninstall" onClose={jest.fn()} />);

    // Wait for initial load
    await waitFor(
      () => {
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      },
      { timeout: 5000 }
    );

    // Click the Uninstall button
    fireEvent.click(screen.getByRole('button', { name: /uninstall/i }));

    // Should show success message, NOT "not currently installed"
    await waitFor(() => {
      const alerts = screen.getAllByRole('alert');
      const hasSuccess = alerts.some((el) => /removed successfully/i.test(el.textContent ?? ''));
      expect(hasSuccess).toBe(true);
      const hasNotInstalled = alerts.some((el) =>
        /not currently installed/i.test(el.textContent ?? '')
      );
      expect(hasNotInstalled).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------
// Reinstall mode
// ---------------------------------------------------------------------------

describe('Reinstall mode', () => {
  it('shows a Reinstall button even when already installed, and calls reinstall()', async () => {
    mockGetStatus.mockResolvedValue(unixStatusInstalled);
    mockReinstall.mockResolvedValue({ success: true });

    render(<CliDialog open mode="reinstall" onClose={jest.fn()} />);

    await waitFor(
      () => {
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      },
      { timeout: 5000 }
    );

    // Should NOT show the install-mode "already installed" gate — reinstall works regardless of state
    expect(screen.queryByText(/^CLI is already installed/i)).not.toBeInTheDocument();

    const button = screen.getByRole('button', { name: /reinstall/i });
    fireEvent.click(button);

    await waitFor(() => {
      expect(mockReinstall).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      const alerts = screen.getAllByRole('alert');
      const hasSuccess = alerts.some((el) =>
        /reinstalled successfully/i.test(el.textContent ?? '')
      );
      expect(hasSuccess).toBe(true);
    });
  });

  it('works even when the CLI is not currently installed', async () => {
    mockGetStatus.mockResolvedValue(unixStatusNotInstalled);
    mockReinstall.mockResolvedValue({ success: true });

    render(<CliDialog open mode="reinstall" onClose={jest.fn()} />);

    await waitFor(
      () => {
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      },
      { timeout: 5000 }
    );

    expect(screen.queryByText(/not currently installed/i)).not.toBeInTheDocument();

    const button = screen.getByRole('button', { name: /reinstall/i });
    expect(button).toBeEnabled();
  });
});
