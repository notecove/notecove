/**
 * Tests for NoteBreadcrumb component
 *
 * Covers the loading skeleton state: when noteId is set but noteSdId is
 * still undefined (metadata loading), the component must render a visible
 * skeleton rather than returning null or rendering an empty invisible box.
 */

import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NoteBreadcrumb } from '../NoteBreadcrumb';

// ---------------------------------------------------------------------------
// OutlineTocSettingsContext mock
// ---------------------------------------------------------------------------

const mockSetOutlineTocVisible = jest.fn();
let mockOutlineTocVisible = true;

jest.mock('../../../contexts/OutlineTocSettingsContext', () => ({
  useOutlineTocSettings: () => ({
    outlineTocVisible: mockOutlineTocVisible,
    setOutlineTocVisible: mockSetOutlineTocVisible,
    showOutlineToc: mockOutlineTocVisible,
    setShowOutlineToc: jest.fn(),
    isLoading: false,
  }),
}));

// ---------------------------------------------------------------------------
// electronAPI mock
// ---------------------------------------------------------------------------

const mockSdList = jest.fn();
const mockFolderList = jest.fn();
const mockGetMetadata = jest.fn();
const mockOnPinned = jest.fn(() => () => {});
const mockDeleteNote = jest.fn().mockResolvedValue(undefined);
type FolderUpdatedData = { sdId: string; operation: string; folderId: string };
let folderUpdatedCallbacks: ((data: FolderUpdatedData) => void)[] = [];
const mockFolderOnUpdated = jest.fn((cb: (data: FolderUpdatedData) => void) => {
  folderUpdatedCallbacks.push(cb);
  return () => {
    folderUpdatedCallbacks = folderUpdatedCallbacks.filter((c) => c !== cb);
  };
});
const mockEmitSelected = jest.fn().mockResolvedValue(undefined);
let lastToggleOutlineCallback: (() => void) | null = null;
const mockOnToggleOutline = jest.fn((cb: () => void) => {
  lastToggleOutlineCallback = cb;
  return () => {};
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    sd: { list: mockSdList },
    folder: {
      list: mockFolderList,
      emitSelected: mockEmitSelected,
      onUpdated: mockFolderOnUpdated,
    },
    note: {
      getMetadata: mockGetMetadata,
      togglePin: jest.fn().mockResolvedValue(undefined),
      onPinned: mockOnPinned,
      delete: mockDeleteNote,
    },
    menu: {
      onToggleOutline: mockOnToggleOutline,
    },
  },
});

const mockClipboardWriteText = jest.fn().mockResolvedValue(undefined);
Object.defineProperty(navigator, 'clipboard', {
  value: { writeText: mockClipboardWriteText },
  writable: true,
  configurable: true,
});

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function renderBreadcrumb(props: Parameters<typeof NoteBreadcrumb>[0]) {
  return render(<NoteBreadcrumb {...props} />);
}

beforeEach(() => {
  jest.clearAllMocks();
  folderUpdatedCallbacks = [];
  mockSdList.mockResolvedValue([{ id: 'sd-1', name: 'My SD' }]);
  mockFolderList.mockResolvedValue([{ id: 'folder-1', name: 'Notes', parentId: null }]);
  mockGetMetadata.mockResolvedValue({ pinned: false });
  mockDeleteNote.mockResolvedValue(undefined);
  mockOutlineTocVisible = true;
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('NoteBreadcrumb', () => {
  describe('when noteId is null', () => {
    it('renders nothing', () => {
      const { container } = renderBreadcrumb({ noteId: null });
      expect(container.firstChild).toBeNull();
    });
  });

  describe('when noteId is set but noteSdId is undefined (loading)', () => {
    it('renders a loading skeleton, not null', () => {
      const { container } = renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: undefined,
        noteFolderId: undefined,
        noteTitle: undefined,
      });
      // Container must have content — component must NOT return null
      expect(container.firstChild).not.toBeNull();
    });

    it('renders a visible skeleton element', () => {
      renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: undefined,
        noteFolderId: undefined,
        noteTitle: undefined,
      });
      // MUI Skeleton renders with role="progressbar" or a data-testid we add
      const skeleton = screen.queryByTestId('breadcrumb-skeleton');
      expect(skeleton).toBeInTheDocument();
    });

    it('does not show sdName or folder path while loading', () => {
      renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: undefined,
        noteFolderId: undefined,
        noteTitle: 'My Note',
      });
      expect(screen.queryByText('My SD')).not.toBeInTheDocument();
      expect(screen.queryByText('Notes')).not.toBeInTheDocument();
    });
  });

  describe('when noteId and noteSdId are both set', () => {
    it('removes the skeleton once noteSdId is provided', async () => {
      const { rerender } = renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: undefined,
        noteFolderId: undefined,
        noteTitle: undefined,
      });

      // Skeleton visible initially
      expect(screen.queryByTestId('breadcrumb-skeleton')).toBeInTheDocument();

      // Props update: noteSdId now available
      await act(async () => {
        rerender(
          <NoteBreadcrumb
            noteId="note-abc"
            noteSdId="sd-1"
            noteFolderId="folder-1"
            noteTitle="My Note"
          />
        );
      });

      await waitFor(() => {
        expect(screen.queryByTestId('breadcrumb-skeleton')).not.toBeInTheDocument();
      });
    });

    it('shows SD name after data loads', async () => {
      renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: 'sd-1',
        noteFolderId: 'folder-1',
        noteTitle: 'My Note',
      });

      await waitFor(() => {
        expect(screen.getByText('My SD')).toBeInTheDocument();
      });
    });

    it('shows folder path after data loads', async () => {
      renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: 'sd-1',
        noteFolderId: 'folder-1',
        noteTitle: 'My Note',
      });

      await waitFor(() => {
        expect(screen.getByText('Notes')).toBeInTheDocument();
      });
    });
  });

  describe('folder click navigation', () => {
    it('calls emitSelected with correct folder ID when a folder segment is clicked', async () => {
      mockFolderList.mockResolvedValue([
        { id: 'folder-root', name: 'Projects', parentId: null },
        { id: 'folder-child', name: 'Work', parentId: 'folder-root' },
      ]);

      renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: 'sd-1',
        noteFolderId: 'folder-child',
        noteTitle: 'My Note',
      });

      await waitFor(() => {
        expect(screen.getByText('Projects')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Projects'));
      expect(mockEmitSelected).toHaveBeenCalledWith('folder-root');
    });

    it('calls emitSelected with correct ID for each folder in nested path', async () => {
      mockFolderList.mockResolvedValue([
        { id: 'folder-root', name: 'Projects', parentId: null },
        { id: 'folder-child', name: 'Work', parentId: 'folder-root' },
      ]);

      renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: 'sd-1',
        noteFolderId: 'folder-child',
        noteTitle: 'My Note',
      });

      await waitFor(() => {
        expect(screen.getByText('Work')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Work'));
      expect(mockEmitSelected).toHaveBeenCalledWith('folder-child');
    });

    it('renders folder segments with cursor pointer style', async () => {
      mockFolderList.mockResolvedValue([{ id: 'folder-1', name: 'Notes', parentId: null }]);

      renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: 'sd-1',
        noteFolderId: 'folder-1',
        noteTitle: 'My Note',
      });

      await waitFor(() => {
        expect(screen.getByText('Notes')).toBeInTheDocument();
      });

      expect(screen.getByText('Notes')).toHaveStyle({ cursor: 'pointer' });
    });
  });

  describe('outline toggle button', () => {
    const baseProps = {
      noteId: 'note-abc',
      noteSdId: 'sd-1',
      noteFolderId: 'folder-1',
      noteTitle: 'My Note',
    };

    it('renders the outline toggle button when noteId is set', () => {
      renderBreadcrumb(baseProps);
      expect(
        screen.getByRole('button', { name: /hide outline|show outline/i })
      ).toBeInTheDocument();
    });

    it('does not render the outline toggle button when noteId is null', () => {
      renderBreadcrumb({ noteId: null });
      expect(
        screen.queryByRole('button', { name: /hide outline|show outline/i })
      ).not.toBeInTheDocument();
    });

    it('shows "Hide outline" tooltip when outline is visible', () => {
      mockOutlineTocVisible = true;
      renderBreadcrumb(baseProps);
      expect(screen.getByRole('button', { name: 'Hide outline' })).toBeInTheDocument();
    });

    it('shows "Show outline" tooltip when outline is hidden', () => {
      mockOutlineTocVisible = false;
      renderBreadcrumb(baseProps);
      expect(screen.getByRole('button', { name: 'Show outline' })).toBeInTheDocument();
    });

    it('calls setOutlineTocVisible(false) when clicked and outline is visible', () => {
      mockOutlineTocVisible = true;
      renderBreadcrumb(baseProps);
      fireEvent.click(screen.getByRole('button', { name: 'Hide outline' }));
      expect(mockSetOutlineTocVisible).toHaveBeenCalledWith(false);
    });

    it('calls setOutlineTocVisible(true) when clicked and outline is hidden', () => {
      mockOutlineTocVisible = false;
      renderBreadcrumb(baseProps);
      fireEvent.click(screen.getByRole('button', { name: 'Show outline' }));
      expect(mockSetOutlineTocVisible).toHaveBeenCalledWith(true);
    });

    it('renders toggle button even when there are no headings (no noteSdId)', () => {
      renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: 'sd-1',
        noteFolderId: null,
        noteTitle: undefined,
      });
      expect(
        screen.getByRole('button', { name: /hide outline|show outline/i })
      ).toBeInTheDocument();
    });

    it('registers menu:toggle-outline handler that toggles outline visibility', () => {
      mockOutlineTocVisible = true;
      renderBreadcrumb(baseProps);
      expect(mockOnToggleOutline).toHaveBeenCalled();
      // Invoke the callback that was registered
      lastToggleOutlineCallback!();
      expect(mockSetOutlineTocVisible).toHaveBeenCalledWith(false);
    });
  });

  describe('sticky positioning (issue #13: breadcrumb must not scroll away)', () => {
    it('renders the breadcrumb bar with sticky positioning pinned to the top', async () => {
      renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: 'sd-1',
        noteFolderId: 'folder-1',
        noteTitle: 'My Note',
      });

      await waitFor(() => {
        expect(screen.getByText('My Note')).toBeInTheDocument();
      });

      expect(screen.getByTestId('note-breadcrumb')).toHaveStyle({
        position: 'sticky',
        top: '0px',
      });
    });

    it('renders the loading skeleton with sticky positioning pinned to the top', () => {
      renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: undefined,
        noteFolderId: undefined,
        noteTitle: undefined,
      });

      expect(screen.getByTestId('note-breadcrumb')).toHaveStyle({
        position: 'sticky',
        top: '0px',
      });
    });
  });

  describe('when noteSdId is null (metadata load failed)', () => {
    it('does not show skeleton — null means load completed, not loading', () => {
      renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: null,
        noteFolderId: null,
        noteTitle: 'My Note',
      });
      expect(screen.queryByTestId('breadcrumb-skeleton')).not.toBeInTheDocument();
    });

    it('still renders the breadcrumb container (not null)', () => {
      const { container } = renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: null,
        noteTitle: 'My Note',
      });
      expect(container.firstChild).not.toBeNull();
    });

    it('shows note title even without SD info', async () => {
      renderBreadcrumb({
        noteId: 'note-abc',
        noteSdId: null,
        noteTitle: 'My Note',
      });
      await waitFor(() => {
        expect(screen.getByText('My Note')).toBeInTheDocument();
      });
    });
  });
});

describe('NoteBreadcrumb — folder path live updates', () => {
  const props = {
    noteId: 'note-1',
    noteSdId: 'sd-1',
    noteFolderId: 'folder-2',
    noteTitle: 'My Note',
  };

  it('refreshes the folder path when a folder in the chain is renamed', async () => {
    mockFolderList.mockResolvedValue([
      { id: 'folder-1', name: 'Projects', parentId: null },
      { id: 'folder-2', name: 'Alpha', parentId: 'folder-1' },
    ]);
    renderBreadcrumb(props);
    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeInTheDocument();
    });

    mockFolderList.mockResolvedValue([
      { id: 'folder-1', name: 'Projects', parentId: null },
      { id: 'folder-2', name: 'Beta', parentId: 'folder-1' },
    ]);
    await act(async () => {
      folderUpdatedCallbacks.forEach((cb) =>
        cb({ sdId: 'sd-1', operation: 'rename', folderId: 'folder-2' })
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Beta')).toBeInTheDocument();
    });
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
  });

  it('refreshes the folder path when an ancestor folder is moved (reparented)', async () => {
    mockFolderList.mockResolvedValue([
      { id: 'folder-1', name: 'Projects', parentId: null },
      { id: 'folder-2', name: 'Alpha', parentId: 'folder-1' },
    ]);
    renderBreadcrumb(props);
    await waitFor(() => {
      expect(screen.getByText('Projects')).toBeInTheDocument();
    });

    mockFolderList.mockResolvedValue([
      { id: 'folder-1', name: 'Projects', parentId: null },
      { id: 'folder-3', name: 'Archive', parentId: null },
      { id: 'folder-2', name: 'Alpha', parentId: 'folder-3' },
    ]);
    await act(async () => {
      folderUpdatedCallbacks.forEach((cb) =>
        cb({ sdId: 'sd-1', operation: 'move', folderId: 'folder-2' })
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Archive')).toBeInTheDocument();
    });
    expect(screen.queryByText('Projects')).not.toBeInTheDocument();
  });

  it('keeps the newest folder path when an older fetch resolves last', async () => {
    const stale = [
      { id: 'folder-1', name: 'Projects', parentId: null },
      { id: 'folder-2', name: 'Alpha', parentId: 'folder-1' },
    ];
    const fresh = [
      { id: 'folder-1', name: 'Projects', parentId: null },
      { id: 'folder-2', name: 'Beta', parentId: 'folder-1' },
    ];
    let resolveSlow: (v: typeof stale) => void = () => {};
    // Initial fetch is slow; the update-triggered fetch is fast
    mockFolderList.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSlow = resolve;
      })
    );
    mockFolderList.mockResolvedValue(fresh);
    renderBreadcrumb(props);
    await waitFor(() => {
      expect(folderUpdatedCallbacks.length).toBeGreaterThan(0);
    });

    await act(async () => {
      folderUpdatedCallbacks.forEach((cb) =>
        cb({ sdId: 'sd-1', operation: 'rename', folderId: 'folder-2' })
      );
    });
    await waitFor(() => {
      expect(screen.getByText('Beta')).toBeInTheDocument();
    });

    // The older request finally resolves with stale data
    await act(async () => {
      resolveSlow(stale);
    });

    expect(screen.getByText('Beta')).toBeInTheDocument();
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
  });

  it('unsubscribes from folder updates on unmount', async () => {
    const { unmount } = renderBreadcrumb(props);
    await waitFor(() => {
      expect(folderUpdatedCallbacks.length).toBeGreaterThan(0);
    });
    unmount();
    expect(folderUpdatedCallbacks).toHaveLength(0);
  });
});

describe('NoteBreadcrumb copy buttons', () => {
  const props = {
    noteId: 'note-abc',
    noteSdId: 'sd-1',
    noteFolderId: 'folder-1',
    noteTitle: 'My Note',
  };

  it('copies the note ID when "Copy note ID" is clicked', async () => {
    renderBreadcrumb(props);
    fireEvent.click(screen.getByLabelText('Copy note ID'));
    await waitFor(() => {
      expect(mockClipboardWriteText).toHaveBeenCalledWith('note-abc');
    });
  });

  it('copies [[noteId|title]] when "Copy note link" is clicked', async () => {
    renderBreadcrumb(props);
    fireEvent.click(screen.getByLabelText('Copy note link'));
    await waitFor(() => {
      expect(mockClipboardWriteText).toHaveBeenCalledWith('[[note-abc|My Note]]');
    });
  });

  it('falls back to "Untitled" in the link when the note has no title', async () => {
    renderBreadcrumb({ ...props, noteTitle: null });
    fireEvent.click(screen.getByLabelText('Copy note link'));
    await waitFor(() => {
      expect(mockClipboardWriteText).toHaveBeenCalledWith('[[note-abc|Untitled]]');
    });
  });

  it('does not render copy buttons when there is no note', () => {
    renderBreadcrumb({ noteId: null });
    expect(screen.queryByLabelText('Copy note ID')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Copy note link')).not.toBeInTheDocument();
  });
});

describe('NoteBreadcrumb delete button', () => {
  const props = {
    noteId: 'note-abc',
    noteSdId: 'sd-1',
    noteFolderId: 'folder-1',
    noteTitle: 'My Note',
  };

  it('renders a "Delete note" button after the pin button', () => {
    renderBreadcrumb(props);
    const pin = screen.getByLabelText('Pin note');
    const del = screen.getByLabelText('Delete note');
    expect(pin.compareDocumentPosition(del) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('does not render the delete button when there is no note', () => {
    renderBreadcrumb({ noteId: null });
    expect(screen.queryByLabelText('Delete note')).not.toBeInTheDocument();
  });

  it('does not render the delete button when the note is already in the trash', () => {
    renderBreadcrumb({ ...props, isNoteDeleted: true });
    expect(screen.queryByLabelText('Delete note')).not.toBeInTheDocument();
  });

  it('asks for confirmation and does not delete until confirmed', () => {
    renderBreadcrumb(props);
    fireEvent.click(screen.getByLabelText('Delete note'));
    expect(screen.getByText('Delete Note?')).toBeInTheDocument();
    expect(mockDeleteNote).not.toHaveBeenCalled();
  });

  it('deletes the note and closes the dialog when confirmed', async () => {
    renderBreadcrumb(props);
    fireEvent.click(screen.getByLabelText('Delete note'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(mockDeleteNote).toHaveBeenCalledWith('note-abc');
    });
    await waitFor(() => {
      expect(screen.queryByText('Delete Note?')).not.toBeInTheDocument();
    });
  });

  it('does not delete when the dialog is cancelled', async () => {
    renderBreadcrumb(props);
    fireEvent.click(screen.getByLabelText('Delete note'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByText('Delete Note?')).not.toBeInTheDocument();
    });
    expect(mockDeleteNote).not.toHaveBeenCalled();
  });
});
