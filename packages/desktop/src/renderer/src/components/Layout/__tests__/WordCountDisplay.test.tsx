/**
 * WordCountDisplay Component Tests
 *
 * Tests for the word count display in the status bar.
 * Uses TDD: these tests are written BEFORE the implementation.
 */

import { render, screen, act, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { WordCountDisplay } from '../WordCountDisplay';
import { WordCountSettingsContext } from '../../../contexts/WordCountSettingsContext';

// Mock electron API
const mockGetInfo = jest.fn();
const mockOnUpdated = jest.fn();
const mockGetFolderWordCount = jest.fn();

const mockElectronAPI = {
  note: {
    getInfo: mockGetInfo,
    onUpdated: mockOnUpdated,
    getFolderWordCount: mockGetFolderWordCount,
  },
};

Object.defineProperty(window, 'electronAPI', {
  value: mockElectronAPI,
  writable: true,
});

// Helper to build context value
const makeContextValue = (
  showWordCount = true,
  includeSubfolders = false,
  isLoading = false,
  overrides: {
    showReadingTime?: boolean;
    wpm?: number;
    numberFormat?: 'system' | 'commas' | 'periods';
    showFolderWordCount?: boolean;
  } = {}
) => ({
  showWordCount,
  showFolderWordCount: overrides.showFolderWordCount ?? true,
  includeSubfolders,
  showReadingTime: overrides.showReadingTime ?? false,
  wpm: overrides.wpm ?? 200,
  numberFormat: overrides.numberFormat ?? 'system',
  isLoading,
  setShowWordCount: jest.fn(),
  setShowFolderWordCount: jest.fn(),
  setIncludeSubfolders: jest.fn(),
  setShowReadingTime: jest.fn(),
  setWpm: jest.fn(),
  setNumberFormat: jest.fn(),
});

const renderDisplay = (
  props: {
    noteId?: string | null;
    sdId?: string | null;
    folderId?: string | null;
    isProjectView?: boolean;
  } = {},
  contextValue = makeContextValue()
) => {
  const { noteId = 'note-1', sdId = 'sd-1', folderId = 'folder-1', isProjectView = false } = props;

  return render(
    <WordCountSettingsContext.Provider value={contextValue}>
      <WordCountDisplay
        noteId={noteId}
        sdId={sdId}
        folderId={folderId}
        isProjectView={isProjectView}
      />
    </WordCountSettingsContext.Provider>
  );
};

describe('WordCountDisplay', () => {
  let cleanupFn: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    cleanupFn = jest.fn();
    mockOnUpdated.mockReturnValue(cleanupFn);
    mockGetInfo.mockResolvedValue({ wordCount: 42 });
    mockGetFolderWordCount.mockResolvedValue(150);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  describe('visibility', () => {
    it('renders nothing when showWordCount is false', () => {
      const { container } = renderDisplay({}, makeContextValue(false));
      expect(container.firstChild).toBeNull();
    });

    it('renders nothing when noteId is null', () => {
      const { container } = renderDisplay({ noteId: null });
      expect(container.firstChild).toBeNull();
    });

    it('renders nothing when sdId is null', () => {
      const { container } = renderDisplay({ sdId: null });
      expect(container.firstChild).toBeNull();
    });
  });

  describe('note word count', () => {
    it('shows note word count after loading', async () => {
      renderDisplay();

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByTestId('word-count-display')).toBeInTheDocument();
        expect(screen.getByText(/42 words/)).toBeInTheDocument();
      });
    });

    it('calls getInfo with the provided noteId', async () => {
      renderDisplay({ noteId: 'my-note-id' });

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(mockGetInfo).toHaveBeenCalledWith('my-note-id');
      });
    });

    it('subscribes to note.onUpdated for live updates', async () => {
      renderDisplay();

      await act(async () => {
        jest.runAllTimers();
      });

      expect(mockOnUpdated).toHaveBeenCalledTimes(1);
    });

    it('cleans up note.onUpdated subscription on unmount', async () => {
      const { unmount } = renderDisplay();

      await act(async () => {
        jest.runAllTimers();
      });

      unmount();
      expect(cleanupFn).toHaveBeenCalled();
    });

    it('re-fetches word count when noteId changes', async () => {
      const { rerender } = render(
        <WordCountSettingsContext.Provider value={makeContextValue()}>
          <WordCountDisplay noteId="note-1" sdId="sd-1" folderId="folder-1" isProjectView={false} />
        </WordCountSettingsContext.Provider>
      );

      await act(async () => {
        jest.runAllTimers();
      });

      expect(mockGetInfo).toHaveBeenCalledWith('note-1');

      mockGetInfo.mockResolvedValue({ wordCount: 99 });

      rerender(
        <WordCountSettingsContext.Provider value={makeContextValue()}>
          <WordCountDisplay noteId="note-2" sdId="sd-1" folderId="folder-1" isProjectView={false} />
        </WordCountSettingsContext.Provider>
      );

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(mockGetInfo).toHaveBeenCalledWith('note-2');
      });
    });

    it('updates word count when note.onUpdated fires', async () => {
      let capturedCallback: ((noteId: string, update: Uint8Array) => void) | null = null;
      mockOnUpdated.mockImplementation((cb) => {
        capturedCallback = cb;
        return cleanupFn;
      });

      renderDisplay({ noteId: 'note-1' });

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/42 words/)).toBeInTheDocument();
      });

      // Simulate an update to our note
      mockGetInfo.mockResolvedValue({ wordCount: 77 });

      await act(async () => {
        capturedCallback!('note-1', new Uint8Array());
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/77 words/)).toBeInTheDocument();
      });
    });

    it('ignores note.onUpdated events for different noteIds', async () => {
      let capturedCallback: ((noteId: string, update: Uint8Array) => void) | null = null;
      mockOnUpdated.mockImplementation((cb) => {
        capturedCallback = cb;
        return cleanupFn;
      });

      renderDisplay({ noteId: 'note-1' });

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/42 words/)).toBeInTheDocument();
      });

      const callCount = mockGetInfo.mock.calls.length;

      // Fire update for a DIFFERENT note
      await act(async () => {
        capturedCallback!('note-other', new Uint8Array());
        jest.runAllTimers();
      });

      // getInfo should NOT have been called again
      expect(mockGetInfo).toHaveBeenCalledTimes(callCount);
    });
  });

  describe('folder word count live updates via note.onUpdated', () => {
    it('refreshes folder word count when note.onUpdated fires for the current note', async () => {
      let capturedCallback: ((noteId: string, update: Uint8Array) => void) | null = null;
      mockOnUpdated.mockImplementation((cb) => {
        capturedCallback = cb;
        return cleanupFn;
      });

      renderDisplay({ noteId: 'note-1', sdId: 'sd-1', folderId: 'folder-1', isProjectView: false });

      await act(async () => {
        jest.runAllTimers();
      });
      await waitFor(() => {
        expect(screen.getByText(/150/)).toBeInTheDocument();
      });

      mockGetFolderWordCount.mockResolvedValue(300);

      await act(async () => {
        capturedCallback!('note-1', new Uint8Array());
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/300/)).toBeInTheDocument();
      });
    });

    it('refreshes folder word count when note.onUpdated fires for a DIFFERENT note', async () => {
      let capturedCallback: ((noteId: string, update: Uint8Array) => void) | null = null;
      mockOnUpdated.mockImplementation((cb) => {
        capturedCallback = cb;
        return cleanupFn;
      });

      renderDisplay({ noteId: 'note-1', sdId: 'sd-1', folderId: 'folder-1', isProjectView: false });

      await act(async () => {
        jest.runAllTimers();
      });
      await waitFor(() => {
        expect(screen.getByText(/150/)).toBeInTheDocument();
      });

      mockGetFolderWordCount.mockResolvedValue(350);

      // Fire update for note-2 (a DIFFERENT note in the same folder)
      await act(async () => {
        capturedCallback!('note-2', new Uint8Array());
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(mockGetFolderWordCount).toHaveBeenCalledWith('sd-1', 'folder-1', false);
        expect(screen.getByText(/350/)).toBeInTheDocument();
      });
    });

    it('does NOT refresh folder word count from note.onUpdated when isProjectView', async () => {
      let capturedCallback: ((noteId: string, update: Uint8Array) => void) | null = null;
      mockOnUpdated.mockImplementation((cb) => {
        capturedCallback = cb;
        return cleanupFn;
      });

      renderDisplay({ noteId: 'note-1', sdId: 'sd-1', folderId: 'folder-1', isProjectView: true });

      await act(async () => {
        jest.runAllTimers();
      });

      const folderCallCount = mockGetFolderWordCount.mock.calls.length;

      await act(async () => {
        capturedCallback!('note-2', new Uint8Array());
        jest.runAllTimers();
      });

      expect(mockGetFolderWordCount).toHaveBeenCalledTimes(folderCallCount);
    });

    it('does NOT refresh folder word count from note.onUpdated when folderId is null', async () => {
      let capturedCallback: ((noteId: string, update: Uint8Array) => void) | null = null;
      mockOnUpdated.mockImplementation((cb) => {
        capturedCallback = cb;
        return cleanupFn;
      });

      renderDisplay({ noteId: 'note-1', sdId: 'sd-1', folderId: null, isProjectView: false });

      await act(async () => {
        jest.runAllTimers();
      });

      const folderCallCount = mockGetFolderWordCount.mock.calls.length;

      await act(async () => {
        capturedCallback!('note-2', new Uint8Array());
        jest.runAllTimers();
      });

      expect(mockGetFolderWordCount).toHaveBeenCalledTimes(folderCallCount);
    });
  });

  describe('folder word count', () => {
    it('shows folder word count in normal view (not project view)', async () => {
      renderDisplay({ isProjectView: false });

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/150/)).toBeInTheDocument();
      });
    });

    it('does NOT show folder word count in project view', async () => {
      renderDisplay({ isProjectView: true });

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/42 words/)).toBeInTheDocument();
      });

      expect(mockGetFolderWordCount).not.toHaveBeenCalled();
    });

    it('does NOT show folder word count when folderId is null', async () => {
      renderDisplay({ folderId: null, isProjectView: false });

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/42 words/)).toBeInTheDocument();
      });

      expect(mockGetFolderWordCount).not.toHaveBeenCalled();
    });

    it('calls getFolderWordCount with correct args', async () => {
      renderDisplay({ sdId: 'my-sd', folderId: 'my-folder', isProjectView: false });

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(mockGetFolderWordCount).toHaveBeenCalledWith('my-sd', 'my-folder', false);
      });
    });

    it('passes includeSubfolders setting to getFolderWordCount', async () => {
      renderDisplay(
        { sdId: 'my-sd', folderId: 'my-folder', isProjectView: false },
        makeContextValue(true, true)
      );

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(mockGetFolderWordCount).toHaveBeenCalledWith('my-sd', 'my-folder', true);
      });
    });
  });

  describe('number formatting', () => {
    it('formats word count with commas when numberFormat is commas', async () => {
      mockGetInfo.mockResolvedValue({ wordCount: 1234 });

      renderDisplay({}, makeContextValue(true, false, false, { numberFormat: 'commas' }));

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/1,234 words/)).toBeInTheDocument();
      });
    });

    it('formats word count with periods when numberFormat is periods', async () => {
      mockGetInfo.mockResolvedValue({ wordCount: 1234 });

      renderDisplay({}, makeContextValue(true, false, false, { numberFormat: 'periods' }));

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/1\.234 words/)).toBeInTheDocument();
      });
    });
  });

  describe('reading time', () => {
    it('shows reading time inline when showReadingTime is true', async () => {
      mockGetInfo.mockResolvedValue({ wordCount: 400 });

      renderDisplay({}, makeContextValue(true, false, false, { showReadingTime: true, wpm: 200 }));

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/400 words · 2 min read/)).toBeInTheDocument();
      });
    });

    it('shows "< 1 min read" for short documents', async () => {
      mockGetInfo.mockResolvedValue({ wordCount: 50 });

      renderDisplay({}, makeContextValue(true, false, false, { showReadingTime: true, wpm: 200 }));

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/50 words · < 1 min read/)).toBeInTheDocument();
      });
    });

    it('does NOT show reading time when showReadingTime is false', async () => {
      mockGetInfo.mockResolvedValue({ wordCount: 400 });

      renderDisplay({}, makeContextValue(true, false, false, { showReadingTime: false }));

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/400 words/)).toBeInTheDocument();
        expect(screen.queryByText(/min read/)).not.toBeInTheDocument();
      });
    });

    it('combines number formatting and reading time correctly', async () => {
      mockGetInfo.mockResolvedValue({ wordCount: 1000 });

      renderDisplay(
        {},
        makeContextValue(true, false, false, {
          showReadingTime: true,
          wpm: 200,
          numberFormat: 'commas',
        })
      );

      await act(async () => {
        jest.runAllTimers();
      });

      await waitFor(() => {
        expect(screen.getByText(/1,000 words · 5 min read/)).toBeInTheDocument();
      });
    });
  });
});
