/**
 * LicenseSettings Tests
 *
 * Tests for the three UI states: inactive (no license), active (valid license),
 * and error (invalid JWT on activate attempt).
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { LicenseSettings } from '../LicenseSettings';

// ---------------------------------------------------------------------------
// Mock window.electronAPI
// ---------------------------------------------------------------------------

const mockLicenseApi = {
  getStatus: jest.fn(),
  activate: jest.fn(),
  deactivate: jest.fn(),
  onChanged: jest.fn().mockReturnValue(jest.fn()), // returns unsubscribe fn
};

beforeEach(() => {
  (global as any).window = (global as any).window ?? {};
  (global as any).window.electronAPI = {
    license: mockLicenseApi,
  };
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const INACTIVE_STATUS = { active: false };

const ACTIVE_STATUS = {
  active: true,
  email: 'drew@example.com',
  features: ['bibtex'],
  licenseType: 'one_time',
  expiresAt: null,
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('LicenseSettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLicenseApi.onChanged.mockReturnValue(jest.fn());
  });

  // =========================================================================
  // Inactive state
  // =========================================================================

  describe('inactive state (no license)', () => {
    beforeEach(() => {
      mockLicenseApi.getStatus.mockResolvedValue(INACTIVE_STATUS);
    });

    it('shows the license key input and activate button', async () => {
      render(<LicenseSettings />);
      await waitFor(() => expect(mockLicenseApi.getStatus).toHaveBeenCalled());

      expect(screen.getByRole('textbox', { name: /license key/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /activate/i })).toBeInTheDocument();
    });

    it('does not show deactivate button when inactive', async () => {
      render(<LicenseSettings />);
      await waitFor(() => expect(mockLicenseApi.getStatus).toHaveBeenCalled());

      expect(screen.queryByRole('button', { name: /deactivate/i })).not.toBeInTheDocument();
    });
  });

  // =========================================================================
  // Active state
  // =========================================================================

  describe('active state (valid license)', () => {
    beforeEach(() => {
      mockLicenseApi.getStatus.mockResolvedValue(ACTIVE_STATUS);
    });

    it('shows email and granted features', async () => {
      render(<LicenseSettings />);
      await waitFor(() => expect(mockLicenseApi.getStatus).toHaveBeenCalled());

      expect(screen.getByText('drew@example.com')).toBeInTheDocument();
      expect(screen.getByText(/bibtex/i)).toBeInTheDocument();
    });

    it('shows deactivate button and hides the key input', async () => {
      render(<LicenseSettings />);
      await waitFor(() => expect(mockLicenseApi.getStatus).toHaveBeenCalled());

      expect(screen.getByRole('button', { name: /deactivate/i })).toBeInTheDocument();
      expect(screen.queryByRole('textbox', { name: /license key/i })).not.toBeInTheDocument();
    });

    it('shows "Never expires" for one_time license with null expiresAt', async () => {
      render(<LicenseSettings />);
      await waitFor(() => expect(mockLicenseApi.getStatus).toHaveBeenCalled());

      expect(screen.getByText(/never expires/i)).toBeInTheDocument();
    });
  });

  // =========================================================================
  // Activate flow
  // =========================================================================

  describe('activate flow', () => {
    beforeEach(() => {
      mockLicenseApi.getStatus.mockResolvedValue(INACTIVE_STATUS);
    });

    it('calls activate with the entered JWT and updates UI on success', async () => {
      mockLicenseApi.activate.mockResolvedValue({ success: true });
      // After activation, getStatus returns active
      mockLicenseApi.getStatus
        .mockResolvedValueOnce(INACTIVE_STATUS)
        .mockResolvedValueOnce(ACTIVE_STATUS);

      render(<LicenseSettings />);
      await waitFor(() => expect(mockLicenseApi.getStatus).toHaveBeenCalled());

      fireEvent.change(screen.getByRole('textbox', { name: /license key/i }), {
        target: { value: 'my-jwt-token' },
      });
      fireEvent.click(screen.getByRole('button', { name: /activate/i }));

      await waitFor(() => expect(mockLicenseApi.activate).toHaveBeenCalledWith('my-jwt-token'));
      await waitFor(() => expect(screen.getByText('drew@example.com')).toBeInTheDocument());
    });

    it('shows error message when activation fails', async () => {
      mockLicenseApi.activate.mockRejectedValue(new Error('Invalid license key'));

      render(<LicenseSettings />);
      await waitFor(() => expect(mockLicenseApi.getStatus).toHaveBeenCalled());

      fireEvent.change(screen.getByRole('textbox', { name: /license key/i }), {
        target: { value: 'bad-jwt' },
      });
      fireEvent.click(screen.getByRole('button', { name: /activate/i }));

      await waitFor(() => expect(screen.getByText(/invalid license key/i)).toBeInTheDocument());
    });

    it('disables activate button when input is empty', async () => {
      render(<LicenseSettings />);
      await waitFor(() => expect(mockLicenseApi.getStatus).toHaveBeenCalled());

      const button = screen.getByRole('button', { name: /activate/i });
      expect(button).toBeDisabled();
    });
  });

  // =========================================================================
  // Deactivate flow
  // =========================================================================

  describe('deactivate flow', () => {
    beforeEach(() => {
      mockLicenseApi.getStatus.mockResolvedValue(ACTIVE_STATUS);
    });

    it('calls deactivate and returns to inactive state', async () => {
      mockLicenseApi.deactivate.mockResolvedValue({ success: true });
      mockLicenseApi.getStatus
        .mockResolvedValueOnce(ACTIVE_STATUS)
        .mockResolvedValueOnce(INACTIVE_STATUS);

      render(<LicenseSettings />);
      await waitFor(() =>
        expect(screen.getByRole('button', { name: /deactivate/i })).toBeInTheDocument()
      );

      fireEvent.click(screen.getByRole('button', { name: /deactivate/i }));

      await waitFor(() => expect(mockLicenseApi.deactivate).toHaveBeenCalled());
      await waitFor(() =>
        expect(screen.getByRole('textbox', { name: /license key/i })).toBeInTheDocument()
      );
    });

    it('shows restart notice after deactivation', async () => {
      mockLicenseApi.deactivate.mockResolvedValue({ success: true });
      mockLicenseApi.getStatus
        .mockResolvedValueOnce(ACTIVE_STATUS)
        .mockResolvedValueOnce(INACTIVE_STATUS);

      render(<LicenseSettings />);
      await waitFor(() =>
        expect(screen.getByRole('button', { name: /deactivate/i })).toBeInTheDocument()
      );

      fireEvent.click(screen.getByRole('button', { name: /deactivate/i }));

      await waitFor(() => expect(screen.getByText(/restart.*take effect/i)).toBeInTheDocument());
    });
  });

  // =========================================================================
  // Restart notice
  // =========================================================================

  describe('restart notice', () => {
    it('shows restart notice after successful activation', async () => {
      mockLicenseApi.getStatus.mockResolvedValue(INACTIVE_STATUS);
      mockLicenseApi.activate.mockResolvedValue({ success: true });
      mockLicenseApi.getStatus
        .mockResolvedValueOnce(INACTIVE_STATUS)
        .mockResolvedValueOnce(ACTIVE_STATUS);

      render(<LicenseSettings />);
      await waitFor(() => expect(mockLicenseApi.getStatus).toHaveBeenCalled());

      fireEvent.change(screen.getByRole('textbox', { name: /license key/i }), {
        target: { value: 'my-jwt-token' },
      });
      fireEvent.click(screen.getByRole('button', { name: /activate/i }));

      await waitFor(() => expect(screen.getByText(/restart.*take effect/i)).toBeInTheDocument());
    });
  });

  // =========================================================================
  // license:changed subscription
  // =========================================================================

  describe('license:changed listener', () => {
    it('subscribes to onChanged on mount and unsubscribes on unmount', async () => {
      const unsubscribe = jest.fn();
      mockLicenseApi.onChanged.mockReturnValue(unsubscribe);
      mockLicenseApi.getStatus.mockResolvedValue(INACTIVE_STATUS);

      const { unmount } = render(<LicenseSettings />);
      await waitFor(() => expect(mockLicenseApi.getStatus).toHaveBeenCalled());

      expect(mockLicenseApi.onChanged).toHaveBeenCalled();

      unmount();
      expect(unsubscribe).toHaveBeenCalled();
    });
  });
});
