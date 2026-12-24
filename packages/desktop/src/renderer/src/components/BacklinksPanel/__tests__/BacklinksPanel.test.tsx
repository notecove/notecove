/**
 * BacklinksPanel Component Tests
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { BacklinksPanel } from '../BacklinksPanel';
import type { BacklinkListItem } from '../../../types/electron';

// ---- StorageDirectoryContext mock -----------------------------------------------

const mockGetAllFolders = jest.fn();
const mockGetSdName = jest.fn();

jest.mock('../../../contexts/StorageDirectoryContext', () => ({
  useStorageDirectories: () => ({
    getAllFolders: mockGetAllFolders,
    getSdName: mockGetSdName,
  }),
}));

// ---- electronAPI mock -------------------------------------------------------

const mockGetBacklinksEnriched = jest.fn();
const mockGetSimilarNotes = jest.fn();
const mockOnNoteUpdated = jest.fn();
const mockOnTaskUpdated = jest.fn();
const mockOnNoteExternalUpdate = jest.fn();

const mockElectronAPI = {
  link: {
    getBacklinksEnriched: mockGetBacklinksEnriched,
    getSimilarNotes: mockGetSimilarNotes,
  },
  note: {
    onUpdated: mockOnNoteUpdated,
    onExternalUpdate: mockOnNoteExternalUpdate,
  },
  task: {
    onUpdated: mockOnTaskUpdated,
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  (window as any).electronAPI = mockElectronAPI;
  mockGetSimilarNotes.mockResolvedValue([]);
  mockGetAllFolders.mockReturnValue([]);
  mockGetSdName.mockReturnValue(undefined);
  mockOnNoteUpdated.mockReturnValue(() => {});
  mockOnTaskUpdated.mockReturnValue(() => {});
  mockOnNoteExternalUpdate.mockReturnValue(() => {});
});

// ---- Test fixtures ----------------------------------------------------------

const noteBacklink: BacklinkListItem = {
  id: 'note-1',
  title: 'My First Note',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: 1700000000000,
  modified: 1700000000000,
  deleted: false,
  pinned: false,
  contentPreview: 'This note links to the current note with some preview text',
  contentText: 'Full text content',
};

const rootNoteBacklink: BacklinkListItem = {
  id: 'note-root',
  title: 'Root Note',
  sdId: 'sd-1',
  folderId: null,
  created: 1700000000000,
  modified: 1700000000000,
  deleted: false,
  pinned: false,
  contentPreview: 'Root-level note content',
  contentText: 'Full text content',
};

const taskBacklink: BacklinkListItem = {
  id: 'task-note-1',
  title: 'Fix the login bug',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: 1700000000000,
  modified: 1700000000000,
  deleted: false,
  pinned: false,
  contentPreview: 'Task content that links here',
  contentText: 'Full task text',
  task: {
    projectSlugPrefix: 'BUG',
    slug: 'BUG-abc',
    stateName: 'Open',
    stateColor: '#22C55E',
  },
};

const testFolders = [
  { id: 'folder-parent', name: 'Work', parentId: null, sdId: 'sd-1' },
  { id: 'folder-1', name: 'Projects', parentId: 'folder-parent', sdId: 'sd-1' },
];

// ---- Tests ------------------------------------------------------------------

describe('BacklinksPanel', () => {
  it('renders note backlinks with title and content preview', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([noteBacklink]);

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('My First Note')).toBeInTheDocument();
    });
    expect(screen.getByText(/This note links to the current note/)).toBeInTheDocument();
  });

  it('renders task backlinks with slug colored by state and title', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([taskBacklink]);

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Fix the login bug')).toBeInTheDocument();
    });
    // The slug chip should show the full short slug
    expect(screen.getByText('BUG-abc')).toBeInTheDocument();
  });

  it('shows empty state message when no backlinks', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([]);

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/No other notes link to this note/)).toBeInTheDocument();
    });
  });

  it('shows loading spinner while fetching', () => {
    // Never resolve the promise to keep loading state
    mockGetBacklinksEnriched.mockReturnValue(new Promise(() => {}));

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('calls onNavigateToNote when clicking a note backlink', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([noteBacklink]);
    const onNavigateToNote = jest.fn();

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={onNavigateToNote}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('My First Note')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('My First Note'));
    expect(onNavigateToNote).toHaveBeenCalledWith('note-1');
  });

  it('calls onTaskClick when clicking a task backlink', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([taskBacklink]);
    const onTaskClick = jest.fn();

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={onTaskClick}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Fix the login bug')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Fix the login bug'));
    expect(onTaskClick).toHaveBeenCalledWith('task-note-1');
  });

  it('calls onClose when close button is clicked', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([]);
    const onClose = jest.fn();

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={onClose}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Close backlinks' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close backlinks' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows count chip with correct number', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([noteBacklink, taskBacklink]);

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('2')).toBeInTheDocument();
    });
  });

  it('does not show count chip when no backlinks', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([]);

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/No other notes link to this note/)).toBeInTheDocument();
    });
    // Count chip should not be present
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  // ---- Breadcrumb tests ------------------------------------------------------

  describe('folder breadcrumbs', () => {
    it('shows folder breadcrumb with SD name for in-folder note backlink', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([noteBacklink]);
      mockGetAllFolders.mockReturnValue(testFolders);
      mockGetSdName.mockImplementation((sdId: string) =>
        sdId === 'sd-1' ? 'My Notes' : undefined
      );

      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('My First Note')).toBeInTheDocument();
      });

      // Breadcrumb: SD name + folder path
      expect(screen.getByText('My Notes / Work / Projects')).toBeInTheDocument();
    });

    it('shows SD name only for root-level note backlink', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([rootNoteBacklink]);
      mockGetAllFolders.mockReturnValue([]);
      mockGetSdName.mockImplementation((sdId: string) =>
        sdId === 'sd-1' ? 'My Notes' : undefined
      );

      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Root Note')).toBeInTheDocument();
      });

      expect(screen.getByText('My Notes')).toBeInTheDocument();
    });

    it('shows no breadcrumb when folderId is null and no SD name', async () => {
      const noSdNote: BacklinkListItem = { ...rootNoteBacklink, sdId: 'unknown-sd' };
      mockGetBacklinksEnriched.mockResolvedValue([noSdNote]);
      mockGetAllFolders.mockReturnValue([]);
      mockGetSdName.mockReturnValue(undefined);

      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Root Note')).toBeInTheDocument();
      });

      // No breadcrumb should render
      expect(screen.queryByText('My Notes')).not.toBeInTheDocument();
    });

    it('shows folder breadcrumb for task backlinks', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([taskBacklink]);
      mockGetAllFolders.mockReturnValue(testFolders);
      mockGetSdName.mockImplementation((sdId: string) =>
        sdId === 'sd-1' ? 'My Notes' : undefined
      );

      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Fix the login bug')).toBeInTheDocument();
      });

      expect(screen.getByText('My Notes / Work / Projects')).toBeInTheDocument();
    });

    it('shows folder breadcrumb in Similar Items section', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([]);
      mockGetSimilarNotes.mockResolvedValue([
        {
          noteId: 'similar-1',
          title: 'Similar Note',
          sdId: 'sd-1',
          folderId: 'folder-1',
          heading: null,
          distance: 0.2,
          inboundLinkCount: 0,
          score: 0.8,
        },
      ]);
      mockGetAllFolders.mockReturnValue(testFolders);
      mockGetSdName.mockImplementation((sdId: string) =>
        sdId === 'sd-1' ? 'My Notes' : undefined
      );

      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Similar Note')).toBeInTheDocument();
      });

      expect(screen.getByText('My Notes / Work / Projects')).toBeInTheDocument();
    });
  });

  describe('link context menu (GH #43)', () => {
    const windowApi = {
      openNoteInNewWindow: jest.fn().mockResolvedValue({ success: true }),
      openTaskInNewWindow: jest.fn().mockResolvedValue({ success: true }),
      openNoteInNewTab: jest.fn().mockResolvedValue({ success: true }),
      openTaskInNewTab: jest.fn().mockResolvedValue({ success: true }),
    };

    beforeEach(() => {
      (window as any).electronAPI = { ...mockElectronAPI, window: windowApi };
    });

    it('right-clicking a note backlink offers Open and Open in new window', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([noteBacklink]);
      const onNavigateToNote = jest.fn();
      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={onNavigateToNote}
          onTaskClick={jest.fn()}
        />
      );
      await waitFor(() => {
        expect(screen.getByText('My First Note')).toBeInTheDocument();
      });

      fireEvent.contextMenu(screen.getByText('My First Note'));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Open' }));
      expect(onNavigateToNote).toHaveBeenCalledWith('note-1');

      fireEvent.contextMenu(screen.getByText('My First Note'));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Open in new window' }));
      expect(windowApi.openNoteInNewWindow).toHaveBeenCalledWith('note-1');
    });

    it('backlink rows are keyboard reachable and open the menu with Shift+F10', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([noteBacklink]);
      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );
      await waitFor(() => {
        expect(screen.getByText('My First Note')).toBeInTheDocument();
      });
      const row = screen.getByText('My First Note').closest('[tabindex="0"]') as HTMLElement;
      expect(row).not.toBeNull();
      expect(row).toHaveAttribute('aria-haspopup', 'menu');
      fireEvent.keyDown(row, { key: 'F10', shiftKey: true });
      expect(screen.getByRole('menu')).toBeInTheDocument();
    });

    it('right-clicking a task backlink opens the task', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([taskBacklink]);
      const onTaskClick = jest.fn();
      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={onTaskClick}
        />
      );
      await waitFor(() => {
        expect(screen.getByText('Fix the login bug')).toBeInTheDocument();
      });

      fireEvent.contextMenu(screen.getByText('Fix the login bug'));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Open' }));
      expect(onTaskClick).toHaveBeenCalledWith('task-note-1');

      fireEvent.contextMenu(screen.getByText('Fix the login bug'));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Open in new window' }));
      expect(windowApi.openTaskInNewWindow).toHaveBeenCalledWith('task-note-1');
    });
  });

  describe('live update on IPC events (GH #71)', () => {
    let capturedNoteUpdated: (() => void) | null;
    let capturedTaskUpdated: (() => void) | null;
    let capturedNoteExternalUpdate: (() => void) | null;
    let unsubscribeNoteUpdated: jest.Mock;
    let unsubscribeTaskUpdated: jest.Mock;
    let unsubscribeNoteExternalUpdate: jest.Mock;

    beforeEach(() => {
      jest.useFakeTimers();
      capturedNoteUpdated = null;
      capturedTaskUpdated = null;
      capturedNoteExternalUpdate = null;
      unsubscribeNoteUpdated = jest.fn();
      unsubscribeTaskUpdated = jest.fn();
      unsubscribeNoteExternalUpdate = jest.fn();

      mockOnNoteUpdated.mockImplementation((cb: () => void) => {
        capturedNoteUpdated = cb;
        return unsubscribeNoteUpdated;
      });
      mockOnTaskUpdated.mockImplementation((cb: () => void) => {
        capturedTaskUpdated = cb;
        return unsubscribeTaskUpdated;
      });
      mockOnNoteExternalUpdate.mockImplementation((cb: () => void) => {
        capturedNoteExternalUpdate = cb;
        return unsubscribeNoteExternalUpdate;
      });
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('refetches backlinks when note.onUpdated fires, after a 500ms debounce', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([]);
      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(mockGetBacklinksEnriched).toHaveBeenCalledTimes(1);
      });

      mockGetBacklinksEnriched.mockResolvedValue([noteBacklink]);

      act(() => {
        capturedNoteUpdated!();
      });

      // Not yet refetched before the debounce elapses
      expect(mockGetBacklinksEnriched).toHaveBeenCalledTimes(1);

      await act(async () => {
        jest.advanceTimersByTime(500);
      });

      await waitFor(() => {
        expect(mockGetBacklinksEnriched).toHaveBeenCalledTimes(2);
      });
    });

    it('refetches backlinks when task.onUpdated fires, after a 500ms debounce', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([]);
      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(mockGetBacklinksEnriched).toHaveBeenCalledTimes(1);
      });

      act(() => {
        capturedTaskUpdated!();
      });
      expect(mockGetBacklinksEnriched).toHaveBeenCalledTimes(1);

      await act(async () => {
        jest.advanceTimersByTime(500);
      });

      await waitFor(() => {
        expect(mockGetBacklinksEnriched).toHaveBeenCalledTimes(2);
      });
    });

    it('refetches backlinks when note.onExternalUpdate fires, after a 500ms debounce', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([]);
      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(mockGetBacklinksEnriched).toHaveBeenCalledTimes(1);
      });

      act(() => {
        capturedNoteExternalUpdate!();
      });
      expect(mockGetBacklinksEnriched).toHaveBeenCalledTimes(1);

      await act(async () => {
        jest.advanceTimersByTime(500);
      });

      await waitFor(() => {
        expect(mockGetBacklinksEnriched).toHaveBeenCalledTimes(2);
      });
    });

    it('collapses multiple rapid update events into a single refetch call', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([]);
      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(mockGetBacklinksEnriched).toHaveBeenCalledTimes(1);
      });

      act(() => {
        capturedNoteUpdated!();
        jest.advanceTimersByTime(100);
        capturedTaskUpdated!();
        jest.advanceTimersByTime(100);
        capturedNoteExternalUpdate!();
      });

      await act(async () => {
        jest.advanceTimersByTime(500);
      });

      await waitFor(() => {
        expect(mockGetBacklinksEnriched).toHaveBeenCalledTimes(2);
      });
    });

    it('unsubscribes all three listeners on unmount', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([]);
      const { unmount } = render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(mockGetBacklinksEnriched).toHaveBeenCalledTimes(1);
      });

      unmount();

      expect(unsubscribeNoteUpdated).toHaveBeenCalled();
      expect(unsubscribeTaskUpdated).toHaveBeenCalled();
      expect(unsubscribeNoteExternalUpdate).toHaveBeenCalled();
    });

    it('does not show the loading spinner during a live-update refresh', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([noteBacklink]);
      render(
        <BacklinksPanel
          noteId="target-note"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('My First Note')).toBeInTheDocument();
      });

      let resolveSecondFetch: ((items: BacklinkListItem[]) => void) | null = null;
      mockGetBacklinksEnriched.mockImplementation(
        () =>
          new Promise<BacklinkListItem[]>((resolve) => {
            resolveSecondFetch = resolve;
          })
      );

      act(() => {
        capturedNoteUpdated!();
      });

      await act(async () => {
        jest.advanceTimersByTime(500);
      });

      // The refresh is in flight (promise not yet resolved) -- no spinner, old content stays
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      expect(screen.getByText('My First Note')).toBeInTheDocument();

      await act(async () => {
        resolveSecondFetch!([noteBacklink, taskBacklink]);
      });
    });

    it('clears the pending debounce timer when noteId changes before it fires, avoiding a stale refetch', async () => {
      mockGetBacklinksEnriched.mockResolvedValue([]);
      const { rerender } = render(
        <BacklinksPanel
          noteId="note-a"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(mockGetBacklinksEnriched).toHaveBeenCalledWith('note-a');
      });

      // Fire an update, then switch notes before the 500ms debounce elapses
      act(() => {
        capturedNoteUpdated!();
        jest.advanceTimersByTime(200);
      });

      rerender(
        <BacklinksPanel
          noteId="note-b"
          onClose={jest.fn()}
          onNavigateToNote={jest.fn()}
          onTaskClick={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(mockGetBacklinksEnriched).toHaveBeenCalledWith('note-b');
      });

      const callsForNoteA = mockGetBacklinksEnriched.mock.calls.filter(
        ([id]) => id === 'note-a'
      ).length;

      // Let the original (now-stale) timer's deadline pass
      await act(async () => {
        jest.advanceTimersByTime(500);
      });

      // No extra fetch for the previously-viewed note should have landed after the switch
      expect(mockGetBacklinksEnriched.mock.calls.filter(([id]) => id === 'note-a').length).toBe(
        callsForNoteA
      );
    });
  });
});
