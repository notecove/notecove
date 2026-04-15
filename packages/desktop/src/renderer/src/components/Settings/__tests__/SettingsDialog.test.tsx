/**
 * Settings Dialog Tests
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SettingsDialog } from '../SettingsDialog';
import { FeatureFlagsProvider } from '../../../contexts/FeatureFlagsContext';
import { CheckboxSettingsProvider } from '../../../contexts/CheckboxSettingsContext';
import { EntitlementsProvider } from '../../../contexts/EntitlementsContext';

// No-op function for mock return values

const noop = () => {};

// Mock window.electronAPI
const mockElectronAPI = {
  sd: {
    list: jest.fn(),
    create: jest.fn(),
    createNew: jest.fn(),
    setActive: jest.fn(),
    getActive: jest.fn(),
    delete: jest.fn(),
    rename: jest.fn(),
    selectPath: jest.fn(),
    getCloudStoragePaths: jest.fn().mockResolvedValue({}),
  },
  project: {
    list: jest.fn().mockResolvedValue([]),
    onCreated: jest.fn().mockReturnValue(noop),
    onUpdated: jest.fn().mockReturnValue(noop),
    onDeleted: jest.fn().mockReturnValue(noop),
  },
  appState: {
    get: jest.fn().mockImplementation((key: string) => {
      // Return enabled for checkbox settings
      if (key === 'checkboxStrikethrough') return Promise.resolve('true');
      if (key === 'checkboxAutoReorder') return Promise.resolve('true');
      if (key === 'checkboxNopeEnabled') return Promise.resolve('true');
      return Promise.resolve(null);
    }),
    set: jest.fn(),
  },
  checkboxSettings: {
    onChanged: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  spellcheckSettings: {
    onChanged: jest.fn(() => () => {
      /* unsubscribe */
    }),
    isWordMisspelled: jest.fn().mockReturnValue(false),
    getWordSuggestions: jest.fn().mockReturnValue([]),
  },
  theme: {
    set: jest.fn().mockResolvedValue(undefined),
    onChanged: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  user: {
    getCurrentProfile: jest.fn().mockResolvedValue({
      profileId: 'test-profile-id',
      username: 'Test User',
      handle: '@testuser',
    }),
    onProfileChanged: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  cliAuth: {
    listAuthorizations: jest.fn().mockResolvedValue([]),
    revokeAuthorization: jest.fn().mockResolvedValue(undefined),
  },
  featureFlags: {
    get: jest.fn().mockResolvedValue(true),
    getAll: jest.fn().mockResolvedValue([]),
    onChange: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  license: {
    getStatus: jest.fn().mockResolvedValue({ active: false }),
    activate: jest.fn(),
    deactivate: jest.fn(),
    onChanged: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
};

/**
 * Wrapper that provides contexts for tests
 */
function TestWrapper({ children }: { children: React.ReactNode }) {
  return (
    <CheckboxSettingsProvider>
      <FeatureFlagsProvider>{children}</FeatureFlagsProvider>
    </CheckboxSettingsProvider>
  );
}

/**
 * Wrapper that also includes EntitlementsProvider (for entitlement-gated tab tests)
 */
function EntitledTestWrapper({ children }: { children: React.ReactNode }) {
  return (
    <CheckboxSettingsProvider>
      <FeatureFlagsProvider>
        <EntitlementsProvider>{children}</EntitlementsProvider>
      </FeatureFlagsProvider>
    </CheckboxSettingsProvider>
  );
}

// Set up global mocks before tests
beforeAll(() => {
  (global as any).window.electronAPI = mockElectronAPI;
  (global as any).window.matchMedia = jest.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  }));
  // JSDOM does not implement ResizeObserver; provide a no-op mock for all tests.
  (global as any).ResizeObserver = jest.fn().mockImplementation(() => ({
    observe: jest.fn(),
    unobserve: jest.fn(),
    disconnect: jest.fn(),
  }));
});

describe('SettingsDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockElectronAPI.sd.list.mockResolvedValue([]);
  });

  it('should render when open is true', () => {
    const onClose = jest.fn();
    render(<SettingsDialog open={true} onClose={onClose} themePreset="light" />);

    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  it('should not render when open is false', () => {
    const onClose = jest.fn();
    render(<SettingsDialog open={false} onClose={onClose} themePreset="light" />);

    expect(screen.queryByText('Settings')).not.toBeInTheDocument();
  });

  it('should show all tabs', async () => {
    const onClose = jest.fn();
    render(
      <TestWrapper>
        <SettingsDialog open={true} onClose={onClose} themePreset="light" />
      </TestWrapper>
    );

    // Wait for feature flags to load (async)
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Storage Directories' })).toBeInTheDocument();
    });

    expect(screen.getByRole('tab', { name: 'Storage Directories' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'User' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Appearance' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'CLI Keys' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Telemetry' })).not.toBeInTheDocument();
  });

  it('should call onClose when close button is clicked', () => {
    const onClose = jest.fn();
    render(<SettingsDialog open={true} onClose={onClose} themePreset="light" />);

    const closeButtons = screen.getAllByRole('button', { name: /close/i });
    if (closeButtons[0]) {
      fireEvent.click(closeButtons[0]); // Click the X button in header
    }

    expect(onClose).toHaveBeenCalled();
  });

  it('should switch tabs when clicked', async () => {
    const onClose = jest.fn();
    render(<SettingsDialog open={true} onClose={onClose} themePreset="light" />);

    // Initially on Storage Directories tab
    await waitFor(() => {
      expect(screen.getByText(/Storage Spaces are dedicated folders/i)).toBeInTheDocument();
    });

    // Click User tab
    const userTab = screen.getByText('User');
    fireEvent.click(userTab);

    await waitFor(() => {
      expect(screen.getByText(/These settings identify you/i)).toBeInTheDocument();
    });

    // Click Appearance tab
    const appearanceTab = screen.getByText('Appearance');
    fireEvent.click(appearanceTab);

    await waitFor(() => {
      expect(screen.getByText(/Customize the look and feel/i)).toBeInTheDocument();
    });
  });

  it('should reset to first tab when closed and reopened', async () => {
    const onClose = jest.fn();
    mockElectronAPI.sd.list.mockResolvedValue([]);

    const { rerender } = render(
      <SettingsDialog open={true} onClose={onClose} themePreset="light" />
    );

    // Wait for initial load
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Storage Directories' })).toHaveAttribute(
        'aria-selected',
        'true'
      );
    });

    // Switch to User tab
    const userTab = screen.getByRole('tab', { name: 'User' });
    fireEvent.click(userTab);

    await waitFor(() => {
      expect(userTab).toHaveAttribute('aria-selected', 'true');
    });

    // Close dialog
    rerender(<SettingsDialog open={false} onClose={onClose} themePreset="light" />);

    // Reopen dialog
    rerender(<SettingsDialog open={true} onClose={onClose} themePreset="light" />);

    // Should be back on Storage Directories tab
    await waitFor(() => {
      const sdTab = screen.getByRole('tab', { name: 'Storage Directories' });
      expect(sdTab).toHaveAttribute('aria-selected', 'true');
    });
  }, 10000);

  describe('Accessibility', () => {
    it('should have aria-labelledby on the Dialog pointing to the title', () => {
      const onClose = jest.fn();
      render(<SettingsDialog open={true} onClose={onClose} themePreset="light" />);

      // MUI Dialog renders in a portal, so use document.querySelector
      const dialog = document.querySelector('[role="dialog"]');
      expect(dialog).not.toBeNull();
      expect(dialog?.getAttribute('aria-labelledby')).toBe('settings-dialog-title');

      const title = document.querySelector('#settings-dialog-title');
      expect(title).not.toBeNull();
      expect(title?.textContent).toMatch(/Settings/i);
    });
  });

  describe('Tab overflow', () => {
    it('should use scrollable variant so Advanced and Keyboard Shortcuts tabs are not clipped', async () => {
      const onClose = jest.fn();
      render(
        <TestWrapper>
          <SettingsDialog open={true} onClose={onClose} themePreset="light" />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByRole('tablist')).toBeInTheDocument();
      });

      // The dialog has 10 tabs in Electron mode. Without variant="scrollable", MUI clips
      // tabs that overflow the container width (Advanced and Keyboard Shortcuts go missing).
      // MUI adds MuiTabs-scrollableX to the scroller div when variant="scrollable".
      const scroller = screen.getByRole('tablist').parentElement;
      expect(scroller).toHaveClass('MuiTabs-scrollableX');
    });
  });

  describe('Tab scroll indicator', () => {
    /** Simulate a scroll position on the MUI scroller element and fire a scroll event. */
    function simulateScrollState(
      scrollLeft: number,
      clientWidth: number,
      scrollWidth: number
    ): void {
      const scroller = screen.getByRole('tablist').parentElement!;
      Object.defineProperty(scroller, 'scrollLeft', {
        value: scrollLeft,
        writable: true,
        configurable: true,
      });
      Object.defineProperty(scroller, 'clientWidth', { value: clientWidth, configurable: true });
      Object.defineProperty(scroller, 'scrollWidth', { value: scrollWidth, configurable: true });
      fireEvent.scroll(scroller);
    }

    it('should show right-scroll arrow when tabs overflow to the right', async () => {
      render(
        <TestWrapper>
          <SettingsDialog open={true} onClose={jest.fn()} themePreset="light" />
        </TestWrapper>
      );
      await waitFor(() => expect(screen.getByRole('tablist')).toBeInTheDocument());

      act(() => simulateScrollState(0, 400, 1000));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /scroll tabs right/i })).toBeInTheDocument();
      });
      expect(screen.queryByRole('button', { name: /scroll tabs left/i })).not.toBeInTheDocument();
    });

    it('should show both arrows when scrolled into the middle', async () => {
      render(
        <TestWrapper>
          <SettingsDialog open={true} onClose={jest.fn()} themePreset="light" />
        </TestWrapper>
      );
      await waitFor(() => expect(screen.getByRole('tablist')).toBeInTheDocument());

      act(() => simulateScrollState(200, 400, 1000));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /scroll tabs left/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /scroll tabs right/i })).toBeInTheDocument();
      });
    });

    it('should hide right-scroll arrow when scrolled to the end', async () => {
      render(
        <TestWrapper>
          <SettingsDialog open={true} onClose={jest.fn()} themePreset="light" />
        </TestWrapper>
      );
      await waitFor(() => expect(screen.getByRole('tablist')).toBeInTheDocument());

      // scrollLeft (600) + clientWidth (400) = 1000 >= scrollWidth (1000) - 1
      act(() => simulateScrollState(600, 400, 1000));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /scroll tabs left/i })).toBeInTheDocument();
      });
      expect(screen.queryByRole('button', { name: /scroll tabs right/i })).not.toBeInTheDocument();
    });

    it('should hide both arrows when no overflow', async () => {
      render(
        <TestWrapper>
          <SettingsDialog open={true} onClose={jest.fn()} themePreset="light" />
        </TestWrapper>
      );
      await waitFor(() => expect(screen.getByRole('tablist')).toBeInTheDocument());

      act(() => simulateScrollState(0, 400, 400));

      // Allow effects to settle
      await act(async () => {});
      expect(screen.queryByRole('button', { name: /scroll tabs right/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /scroll tabs left/i })).not.toBeInTheDocument();
    });
  });

  describe('Keyboard Shortcuts tab', () => {
    it('should include a Keyboard Shortcuts tab', async () => {
      const onClose = jest.fn();
      render(
        <TestWrapper>
          <SettingsDialog open={true} onClose={onClose} themePreset="light" />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'Keyboard Shortcuts' })).toBeInTheDocument();
      });
    });

    it('should show keyboard shortcuts content when tab is clicked', async () => {
      const onClose = jest.fn();
      render(
        <TestWrapper>
          <SettingsDialog open={true} onClose={onClose} themePreset="light" />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'Keyboard Shortcuts' })).toBeInTheDocument();
      });

      const shortcutsTab = screen.getByRole('tab', { name: 'Keyboard Shortcuts' });
      fireEvent.click(shortcutsTab);

      await waitFor(() => {
        expect(screen.getByText('Bold')).toBeInTheDocument();
      });
    });
  });

  describe('BibTeX tab entitlement gating', () => {
    it('hides the BibTeX tab when license is not active', async () => {
      mockElectronAPI.license.getStatus.mockResolvedValue({ active: false });

      render(
        <EntitledTestWrapper>
          <SettingsDialog open={true} onClose={jest.fn()} themePreset="light" />
        </EntitledTestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'Storage Directories' })).toBeInTheDocument();
      });

      expect(screen.queryByRole('tab', { name: 'BibTeX' })).not.toBeInTheDocument();
    });

    it('shows the BibTeX tab when license grants the bibtex feature', async () => {
      mockElectronAPI.license.getStatus.mockResolvedValue({
        active: true,
        features: ['bibtex'],
      });

      render(
        <EntitledTestWrapper>
          <SettingsDialog open={true} onClose={jest.fn()} themePreset="light" />
        </EntitledTestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'BibTeX' })).toBeInTheDocument();
      });
    });
  });

  describe('Theme Preset Picker', () => {
    it('should call theme.set IPC when a dark preset is clicked', async () => {
      const onClose = jest.fn();
      mockElectronAPI.sd.list.mockResolvedValue([]);

      render(<SettingsDialog open={true} onClose={onClose} themePreset="light" />);

      // Navigate to Appearance tab
      const appearanceTab = screen.getByText('Appearance');
      fireEvent.click(appearanceTab);

      await waitFor(() => {
        expect(screen.getByText(/Customize the look and feel/i)).toBeInTheDocument();
      });

      // Click VS Code Dark preset button
      const vsDarkButton = screen.getByRole('button', { name: /VS Code Dark/i });
      fireEvent.click(vsDarkButton);

      await waitFor(() => {
        expect(mockElectronAPI.theme.set).toHaveBeenCalledWith('vs-code-dark');
      });
    });

    it('should show the active preset as selected', async () => {
      const onClose = jest.fn();

      render(<SettingsDialog open={true} onClose={onClose} themePreset="github-dark" />);

      const appearanceTab = screen.getByText('Appearance');
      fireEvent.click(appearanceTab);

      await waitFor(() => {
        const githubButton = screen.getByRole('button', { name: /GitHub Dark/i });
        expect(githubButton).toHaveAttribute('aria-pressed', 'true');
      });
    });
  });
});
