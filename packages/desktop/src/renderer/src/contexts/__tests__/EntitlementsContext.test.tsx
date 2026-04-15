/**
 * EntitlementsContext Tests
 *
 * Tests for the renderer-side entitlements context:
 * - Loads license status on mount
 * - isEntitled() reflects features from the license
 * - Updates when license:changed fires
 * - Returns false for all features when no license
 */

import { render, screen, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { EntitlementsProvider, useEntitlements } from '../EntitlementsContext';

// ---------------------------------------------------------------------------
// Mock window.electronAPI
// ---------------------------------------------------------------------------

let onChangedCallback: ((status: LicenseStatus) => void) | null = null;

const mockLicenseApi = {
  getStatus: jest.fn(),
  onChanged: jest.fn().mockImplementation((cb: (s: LicenseStatus) => void) => {
    onChangedCallback = cb;
    return () => {
      onChangedCallback = null;
    };
  }),
};

interface LicenseStatus {
  active: boolean;
  email?: string;
  features?: string[];
  licenseType?: string;
  expiresAt?: number | null;
}

beforeAll(() => {
  (global as any).window = (global as any).window ?? {};
  (global as any).window.electronAPI = { license: mockLicenseApi };
});

// ---------------------------------------------------------------------------
// Test component
// ---------------------------------------------------------------------------

function TestConsumer({ feature }: { feature: string }) {
  const { isEntitled, loading } = useEntitlements();
  if (loading) return <div>loading</div>;
  return <div>{isEntitled(feature) ? 'entitled' : 'not-entitled'}</div>;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('EntitlementsContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onChangedCallback = null;
    mockLicenseApi.onChanged.mockImplementation((cb: (s: LicenseStatus) => void) => {
      onChangedCallback = cb;
      return () => {
        onChangedCallback = null;
      };
    });
  });

  it('shows not-entitled when no license', async () => {
    mockLicenseApi.getStatus.mockResolvedValue({ active: false });

    render(
      <EntitlementsProvider>
        <TestConsumer feature="bibtex" />
      </EntitlementsProvider>
    );

    await waitFor(() => expect(screen.getByText('not-entitled')).toBeInTheDocument());
  });

  it('shows entitled when license grants the feature', async () => {
    mockLicenseApi.getStatus.mockResolvedValue({
      active: true,
      features: ['bibtex'],
    });

    render(
      <EntitlementsProvider>
        <TestConsumer feature="bibtex" />
      </EntitlementsProvider>
    );

    await waitFor(() => expect(screen.getByText('entitled')).toBeInTheDocument());
  });

  it('shows not-entitled for a feature not in the license', async () => {
    mockLicenseApi.getStatus.mockResolvedValue({
      active: true,
      features: ['bibtex'],
    });

    render(
      <EntitlementsProvider>
        <TestConsumer feature="some-other-feature" />
      </EntitlementsProvider>
    );

    await waitFor(() => expect(screen.getByText('not-entitled')).toBeInTheDocument());
  });

  it('updates when license:changed fires with new active status', async () => {
    mockLicenseApi.getStatus.mockResolvedValue({ active: false });

    render(
      <EntitlementsProvider>
        <TestConsumer feature="bibtex" />
      </EntitlementsProvider>
    );

    await waitFor(() => expect(screen.getByText('not-entitled')).toBeInTheDocument());

    act(() => {
      onChangedCallback?.({ active: true, features: ['bibtex'] });
    });

    await waitFor(() => expect(screen.getByText('entitled')).toBeInTheDocument());
  });

  it('subscribes to onChanged and unsubscribes on unmount', async () => {
    mockLicenseApi.getStatus.mockResolvedValue({ active: false });

    const { unmount } = render(
      <EntitlementsProvider>
        <TestConsumer feature="bibtex" />
      </EntitlementsProvider>
    );

    await waitFor(() => expect(mockLicenseApi.onChanged).toHaveBeenCalled());

    unmount();
    expect(onChangedCallback).toBeNull();
  });
});
