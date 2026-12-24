/**
 * Tests for CloudSyncWarningBanner
 *
 * Verifies rendering, provider-specific actions, dismiss, and IPC calls.
 */

import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CloudSyncWarningBanner } from '../CloudSyncWarningBanner';

// ---- electronAPI mock -------------------------------------------------------

const mockOnCloudSyncWarning = jest.fn();
const mockPinCloudSync = jest.fn();
const mockDismissCloudSyncWarning = jest.fn();

const mockElectronAPI = {
  sd: {
    onCloudSyncWarning: mockOnCloudSyncWarning,
    pinCloudSync: mockPinCloudSync,
    dismissCloudSyncWarning: mockDismissCloudSyncWarning,
  },
  shell: {
    openExternal: jest.fn(),
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  (window as any).electronAPI = mockElectronAPI;
  // Default: onCloudSyncWarning returns a no-op cleanup
  mockOnCloudSyncWarning.mockReturnValue(jest.fn());
  mockPinCloudSync.mockResolvedValue({ success: true, needsManualAction: false });
  mockDismissCloudSyncWarning.mockResolvedValue(undefined);
});

afterEach(() => {
  delete (window as any).electronAPI;
});

// Helper to fire the warning callback registered via onCloudSyncWarning
function fireWarning(data: {
  sdId: string;
  provider: 'icloud' | 'gdrive' | 'dropbox' | 'onedrive';
  providerName: string;
  canAutoPin: boolean;
}) {
  const callback = mockOnCloudSyncWarning.mock.calls[0]?.[0];
  if (!callback) throw new Error('onCloudSyncWarning was not called during mount');
  act(() => {
    callback(data);
  });
}

const ICLOUD_WARNING = {
  sdId: 'sd-abc123',
  provider: 'icloud' as const,
  providerName: 'iCloud Drive',
  canAutoPin: true,
};

const GDRIVE_WARNING = {
  sdId: 'sd-gdrive',
  provider: 'gdrive' as const,
  providerName: 'Google Drive',
  canAutoPin: true,
};

const DROPBOX_WARNING = {
  sdId: 'sd-dropbox',
  provider: 'dropbox' as const,
  providerName: 'Dropbox',
  canAutoPin: false,
};

const ONEDRIVE_WARNING = {
  sdId: 'sd-onedrive',
  provider: 'onedrive' as const,
  providerName: 'OneDrive',
  canAutoPin: false,
};

// ---- tests ------------------------------------------------------------------

describe('CloudSyncWarningBanner', () => {
  it('renders nothing before a warning is received', () => {
    const { container } = render(<CloudSyncWarningBanner />);
    expect(container.firstChild).toBeNull();
  });

  it('subscribes to onCloudSyncWarning on mount', () => {
    render(<CloudSyncWarningBanner />);
    expect(mockOnCloudSyncWarning).toHaveBeenCalledTimes(1);
  });

  it('calls cleanup on unmount', () => {
    const cleanup = jest.fn();
    mockOnCloudSyncWarning.mockReturnValue(cleanup);
    const { unmount } = render(<CloudSyncWarningBanner />);
    unmount();
    expect(cleanup).toHaveBeenCalled();
  });

  describe('iCloud (canAutoPin=true)', () => {
    it('shows provider name when warning fires', () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(ICLOUD_WARNING);
      expect(screen.getByText(/iCloud Drive/i)).toBeInTheDocument();
    });

    it('shows "Keep Downloaded" button', () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(ICLOUD_WARNING);
      expect(screen.getByRole('button', { name: /keep downloaded/i })).toBeInTheDocument();
    });

    it('calls pinCloudSync with correct args when Keep Downloaded is clicked', async () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(ICLOUD_WARNING);
      fireEvent.click(screen.getByRole('button', { name: /keep downloaded/i }));
      await waitFor(() => {
        expect(mockPinCloudSync).toHaveBeenCalledWith({
          sdId: 'sd-abc123',
          provider: 'icloud',
        });
      });
    });

    it('hides the banner after Keep Downloaded succeeds', async () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(ICLOUD_WARNING);
      fireEvent.click(screen.getByRole('button', { name: /keep downloaded/i }));
      await waitFor(() => {
        expect(screen.queryByText(/iCloud Drive/i)).not.toBeInTheDocument();
      });
    });
  });

  describe('Google Drive (canAutoPin=true)', () => {
    it('shows "Keep Downloaded" button for GDrive', () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(GDRIVE_WARNING);
      expect(screen.getByRole('button', { name: /keep downloaded/i })).toBeInTheDocument();
    });
  });

  describe('Dropbox (canAutoPin=false)', () => {
    it('shows "Show Instructions" instead of "Keep Downloaded"', () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(DROPBOX_WARNING);
      expect(screen.getByRole('button', { name: /show instructions/i })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /keep downloaded/i })).not.toBeInTheDocument();
    });

    it('shows inline instructions when Show Instructions is clicked', () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(DROPBOX_WARNING);
      fireEvent.click(screen.getByRole('button', { name: /show instructions/i }));
      // Should show some instructions text
      expect(screen.getByText(/right-click/i)).toBeInTheDocument();
    });

    it('does NOT call pinCloudSync for Dropbox', async () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(DROPBOX_WARNING);
      fireEvent.click(screen.getByRole('button', { name: /show instructions/i }));
      expect(mockPinCloudSync).not.toHaveBeenCalled();
    });
  });

  describe('OneDrive (canAutoPin=false)', () => {
    it('shows "Show Instructions" for OneDrive', () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(ONEDRIVE_WARNING);
      expect(screen.getByRole('button', { name: /show instructions/i })).toBeInTheDocument();
    });
  });

  describe('Dismiss', () => {
    it('shows a dismiss button', () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(ICLOUD_WARNING);
      // dismiss is typically an X/close button or "Dismiss" text
      const dismissBtn = screen.getByRole('button', { name: /dismiss/i });
      expect(dismissBtn).toBeInTheDocument();
    });

    it('calls dismissCloudSyncWarning when dismissed', async () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(ICLOUD_WARNING);
      fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
      await waitFor(() => {
        expect(mockDismissCloudSyncWarning).toHaveBeenCalledWith({ sdId: 'sd-abc123' });
      });
    });

    it('hides the banner after dismiss', async () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(ICLOUD_WARNING);
      fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
      await waitFor(() => {
        expect(screen.queryByText(/iCloud Drive/i)).not.toBeInTheDocument();
      });
    });
  });

  describe('multiple warnings', () => {
    it('shows the most recent warning', () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(ICLOUD_WARNING);
      fireWarning(GDRIVE_WARNING);
      expect(screen.getByText(/Google Drive/i)).toBeInTheDocument();
    });
  });

  describe('Learn More', () => {
    it('opens the correct learn-more URL when Learn More is clicked', () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(ICLOUD_WARNING);
      fireEvent.click(screen.getByRole('button', { name: /learn more/i }));
      expect(mockElectronAPI.shell.openExternal).toHaveBeenCalledWith(
        'https://notecove.io/docs/howto/keep-data-offline'
      );
    });
  });

  describe('Accessibility - D-02 ARIA live regions', () => {
    it('should have role="alert" on the banner element', () => {
      render(<CloudSyncWarningBanner />);
      fireWarning(ICLOUD_WARNING);
      // MUI Alert renders role="alert" by default for severity="info" in assertive context
      // We need to ensure aria-live="assertive" is set
      const alert = screen.getByRole('alert');
      expect(alert).toBeInTheDocument();
    });

    it('should have aria-live="assertive" on the banner element', () => {
      const { container } = render(<CloudSyncWarningBanner />);
      fireWarning(ICLOUD_WARNING);
      const alert = container.querySelector('[aria-live="assertive"]');
      expect(alert).toBeInTheDocument();
    });
  });
});
