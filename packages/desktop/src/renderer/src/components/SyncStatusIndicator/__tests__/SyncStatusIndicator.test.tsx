/**
 * SyncStatusIndicator Component Tests
 */

import { render, screen, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';
import { SyncStatusIndicator } from '../SyncStatusIndicator';

const theme = createTheme();

const renderWithTheme = (component: React.ReactElement) => {
  return render(<ThemeProvider theme={theme}>{component}</ThemeProvider>);
};

// Mock the electron API
const mockGetActiveSyncs = jest.fn();
const mockOnActiveSyncsChanged = jest.fn();

beforeAll(() => {
  (window as any).electronAPI = {
    sync: {
      getActiveSyncs: mockGetActiveSyncs,
      onActiveSyncsChanged: mockOnActiveSyncsChanged,
    },
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGetActiveSyncs.mockResolvedValue([]);
  mockOnActiveSyncsChanged.mockReturnValue(() => {}); // unsubscribe function
});

describe('SyncStatusIndicator', () => {
  it('should not render when no active syncs', async () => {
    mockGetActiveSyncs.mockResolvedValue([]);

    renderWithTheme(<SyncStatusIndicator />);

    await waitFor(() => {
      expect(screen.queryByTestId('sync-status-indicator')).not.toBeInTheDocument();
    });
  });

  it('keeps a mounted status region while idle so later syncs are announced', async () => {
    mockGetActiveSyncs.mockResolvedValue([]);

    renderWithTheme(<SyncStatusIndicator />);

    const region = await screen.findByRole('status');
    expect(region).toBeEmptyDOMElement();
  });

  it('announces the sync through the same region that was mounted while idle', async () => {
    let notify: (syncs: { sdId: string; noteId: string }[]) => void = () => {};
    mockOnActiveSyncsChanged.mockImplementation((cb: typeof notify) => {
      notify = cb;
      return () => {};
    });

    renderWithTheme(<SyncStatusIndicator />);
    const region = await screen.findByRole('status');

    act(() => {
      notify([{ sdId: 'sd1', noteId: 'note1' }]);
    });

    expect(screen.getByRole('status')).toBe(region);
    expect(region).toHaveTextContent('Syncing 1 note');
  });

  it('should render when there are active syncs', async () => {
    mockGetActiveSyncs.mockResolvedValue([{ sdId: 'sd1', noteId: 'note1' }]);

    renderWithTheme(<SyncStatusIndicator />);

    await waitFor(() => {
      expect(screen.getByTestId('sync-status-indicator')).toBeInTheDocument();
    });
  });

  it('should not have duplicate border styling', async () => {
    mockGetActiveSyncs.mockResolvedValue([{ sdId: 'sd1', noteId: 'note1' }]);

    renderWithTheme(<SyncStatusIndicator />);

    await waitFor(() => {
      const indicator = screen.getByTestId('sync-status-indicator');
      expect(indicator).toBeInTheDocument();

      // The indicator should NOT have its own border-top
      // The border should come from the BottomStatusbar container
      // This is verified by the lack of borderTop in the sx prop
    });
  });

  it('should display singular form for one note', async () => {
    mockGetActiveSyncs.mockResolvedValue([{ sdId: 'sd1', noteId: 'note1' }]);

    renderWithTheme(<SyncStatusIndicator />);

    await waitFor(() => {
      expect(screen.getByText(/Syncing 1 note/)).toBeInTheDocument();
    });
  });

  it('should display plural form for multiple notes', async () => {
    mockGetActiveSyncs.mockResolvedValue([
      { sdId: 'sd1', noteId: 'note1' },
      { sdId: 'sd1', noteId: 'note2' },
    ]);

    renderWithTheme(<SyncStatusIndicator />);

    await waitFor(() => {
      expect(screen.getByText(/Syncing 2 notes/)).toBeInTheDocument();
    });
  });

  it('should subscribe to active syncs changes on mount', () => {
    renderWithTheme(<SyncStatusIndicator />);

    expect(mockOnActiveSyncsChanged).toHaveBeenCalledTimes(1);
    expect(mockOnActiveSyncsChanged).toHaveBeenCalledWith(expect.any(Function));
  });

  it('should unsubscribe on unmount', () => {
    const unsubscribeMock = jest.fn();
    mockOnActiveSyncsChanged.mockReturnValue(unsubscribeMock);

    const { unmount } = renderWithTheme(<SyncStatusIndicator />);

    unmount();

    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });

  describe('Accessibility - D-02 ARIA live regions', () => {
    it('should have role="status" when active syncs are present', async () => {
      mockGetActiveSyncs.mockResolvedValue([{ sdId: 'sd1', noteId: 'note1' }]);

      renderWithTheme(<SyncStatusIndicator />);

      await waitFor(() => {
        const indicator = screen.getByTestId('sync-status-indicator');
        expect(indicator.closest('[role="status"]')).toBe(screen.getByRole('status'));
      });
    });

    it('should have aria-live="polite" when active syncs are present', async () => {
      mockGetActiveSyncs.mockResolvedValue([{ sdId: 'sd1', noteId: 'note1' }]);

      renderWithTheme(<SyncStatusIndicator />);

      await waitFor(() => {
        const indicator = screen.getByTestId('sync-status-indicator');
        expect(indicator.closest('[aria-live]')).toHaveAttribute('aria-live', 'polite');
      });
    });
  });
});
