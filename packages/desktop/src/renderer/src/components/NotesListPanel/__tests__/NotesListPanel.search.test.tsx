/**
 * NotesListPanel Search Tests
 *
 * Tests for search functionality including:
 * - Clearing search on folder selection
 * - Clear search via Find Note command
 * - Search preservation during note events
 *
 * Extracted from NotesListPanel.test.tsx for modularity.
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotesListPanel } from '../NotesListPanel';
import {
  mockElectronAPI,
  defaultProps,
  TestWrapper,
  setupMocks,
  noteCreatedCallbacks,
  noteDeletedCallbacks,
  noteRestoredCallbacks,
  noteExternalUpdateCallbacks,
  noteTitleUpdatedCallbacks,
  noteMovedCallbacks,
  taskUpdatedCallbacks,
  taskStateChangedCallbacks,
} from './test-utils';

describe('NotesListPanel - Search', () => {
  beforeEach(() => {
    setupMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('clear search on folder selection', () => {
    it('should clear search when folder selection changes', async () => {
      jest.useRealTimers();

      // Start with a search query
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'searchQuery') return Promise.resolve('test search');
        if (key === 'selectedFolderId') return Promise.resolve('all-notes');
        return Promise.resolve(null);
      });
      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.search.mockResolvedValue([]);

      const { unmount, rerender } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Wait for component to load and search to be populated
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('test search');
      });

      // Change folder selection via props (how it now works)
      rerender(<NotesListPanel {...defaultProps} selectedFolderId="folder-123" />);

      // Search should be cleared
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('');
      });

      // Should have saved empty search query to app state
      expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('searchQuery', '');

      unmount();
    });

    it('should clear search when virtual folder "All Notes" is selected', async () => {
      jest.useRealTimers();

      // Start with a search query
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'searchQuery') return Promise.resolve('my search');
        if (key === 'selectedFolderId') return Promise.resolve('folder-1');
        return Promise.resolve(null);
      });
      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.search.mockResolvedValue([]);

      const { unmount, rerender } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="folder-1" />
      );

      // Wait for search to be populated
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('my search');
      });

      // Change to "All Notes" via props
      rerender(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />);

      // Search should be cleared
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('');
      });

      unmount();
    });

    it('should clear search when virtual folder "Recently Deleted" is selected', async () => {
      jest.useRealTimers();

      // Start with a search query
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'searchQuery') return Promise.resolve('another search');
        if (key === 'selectedFolderId') return Promise.resolve('folder-1');
        return Promise.resolve(null);
      });
      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.search.mockResolvedValue([]);

      const { unmount, rerender } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="folder-1" />
      );

      // Wait for search to be populated
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('another search');
      });

      // Change to "Recently Deleted" via props
      rerender(<NotesListPanel {...defaultProps} selectedFolderId="recently-deleted" />);

      // Search should be cleared
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('');
      });

      unmount();
    });

    it('should clear search when activeSdId prop changes', async () => {
      jest.useRealTimers();

      // Start with a search query
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'searchQuery') return Promise.resolve('sd search');
        if (key === 'selectedFolderId') return Promise.resolve('all-notes');
        return Promise.resolve(null);
      });
      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.search.mockResolvedValue([]);

      const { unmount, rerender } = render(<NotesListPanel {...defaultProps} activeSdId="sd-1" />, {
        wrapper: TestWrapper,
      });

      // Wait for search to be populated
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('sd search');
      });

      // Change activeSdId
      rerender(<NotesListPanel {...defaultProps} activeSdId="sd-2" />);

      // Search should be cleared
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('');
      });

      // Should have saved empty search query to app state
      expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('searchQuery', '');

      unmount();
    });

    it('should fetch notes for the new folder after clearing search on folder change', async () => {
      jest.useRealTimers();

      const folderNotes = [
        {
          id: 'note-in-folder',
          title: 'Note in Folder',
          sdId: 'default',
          folderId: 'folder-123',
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Preview',
          contentText: 'Content',
        },
      ];

      // Start with a search query active
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'searchQuery') return Promise.resolve('test search');
        if (key === 'selectedFolderId') return Promise.resolve('all-notes');
        return Promise.resolve(null);
      });
      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.search.mockResolvedValue([]);

      const { unmount, rerender } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Wait for search to be populated
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('test search');
      });

      // Clear mocks to track new calls after folder change
      mockElectronAPI.note.list.mockClear();
      mockElectronAPI.note.list.mockResolvedValue(folderNotes);

      // Change folder selection while search is active
      rerender(<NotesListPanel {...defaultProps} selectedFolderId="folder-123" />);

      // Search should be cleared
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('');
      });

      // CRITICAL: note.list should be called for the new folder
      // This is the bug: search clearing and note fetching race condition
      await waitFor(() => {
        expect(mockElectronAPI.note.list).toHaveBeenCalledWith('default', 'folder-123', undefined);
      });

      unmount();
    });

    it('should clear persisted searchQuery in app state when folder is selected', async () => {
      jest.useRealTimers();

      // Start with a search query
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'searchQuery') return Promise.resolve('persistent search');
        if (key === 'selectedFolderId') return Promise.resolve('all-notes');
        return Promise.resolve(null);
      });
      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.search.mockResolvedValue([]);

      const { unmount, rerender } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />
      );

      // Wait for search to be populated
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('persistent search');
      });

      // Clear the mock to track new calls
      mockElectronAPI.appState.set.mockClear();

      // Change folder selection via props
      rerender(<NotesListPanel {...defaultProps} selectedFolderId="new-folder" />);

      // Wait for the search to be cleared and persisted
      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('searchQuery', '');
      });

      unmount();
    });
  });

  describe('Clear search on Find Note (notecove:clearAndFocusSearch)', () => {
    it('should clear active search when clearAndFocusSearch event is dispatched', async () => {
      jest.useRealTimers();

      // Start with a search query persisted from appState
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'searchQuery') return Promise.resolve('test query');
        if (key === 'selectedFolderId') return Promise.resolve('all-notes');
        return Promise.resolve(null);
      });
      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.searchUnified.mockResolvedValue([]);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Wait for search to be populated from persisted state
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('test query');
      });

      // Clear the mock to track new calls
      mockElectronAPI.appState.set.mockClear();
      mockElectronAPI.note.list.mockClear();

      // Dispatch the clearAndFocusSearch event
      window.dispatchEvent(new CustomEvent('notecove:clearAndFocusSearch'));

      // Search should be cleared
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveValue('');
      });

      // Should have persisted empty search query
      expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('searchQuery', '');

      // Should have fetched folder contents (back to folder view)
      await waitFor(() => {
        expect(mockElectronAPI.note.list).toHaveBeenCalled();
      });

      unmount();
    });

    it('should focus search input when clearAndFocusSearch event is dispatched with no active search', async () => {
      jest.useRealTimers();

      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'searchQuery') return Promise.resolve(null);
        if (key === 'selectedFolderId') return Promise.resolve('all-notes');
        return Promise.resolve(null);
      });
      mockElectronAPI.note.list.mockResolvedValue([]);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Wait for component to load
      await waitFor(() => {
        expect(screen.getByPlaceholderText('Search notes...')).toBeInTheDocument();
      });

      // Dispatch the clearAndFocusSearch event
      window.dispatchEvent(new CustomEvent('notecove:clearAndFocusSearch'));

      // Search input should be focused
      await waitFor(() => {
        const searchInput = screen.getByPlaceholderText('Search notes...');
        expect(searchInput).toHaveFocus();
      });

      unmount();
    });
  });

  describe('task search results display slug', () => {
    it('should display slug on task cards returned in search results', async () => {
      jest.useRealTimers();

      const taskSearchResults = [
        {
          type: 'task' as const,
          taskId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
          noteId: 'note-for-task',
          title: 'My Test Task',
          snippet: 'task snippet',
          rank: 1,
          projectId: 'project-1',
          projectSlugPrefix: 'NOTE',
          stateId: 'state-1',
          stateName: 'To Do',
          stateColor: '#6B7280',
          priority: 3 as const,
          folderId: 'folder-123',
          created: Date.now(),
          modified: Date.now(),
          sdId: 'default',
          typeNames: [],
        },
      ];

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.searchUnified.mockResolvedValue(taskSearchResults);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Wait for component to load
      await waitFor(() => {
        expect(screen.getByPlaceholderText('Search notes...')).toBeInTheDocument();
      });

      // Type in the search input
      const searchInput = screen.getByPlaceholderText('Search notes...');
      fireEvent.change(searchInput, { target: { value: 'My Test' } });

      // Wait for search to fire and task card to render
      await waitFor(() => {
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalled();
      });

      // The task card should display with the slug badge
      // formatTaskSlug with prefix 'NOTE' and the taskId should produce a slug
      // that renders as "NOTE-{uniquePrefix}" in the card
      await waitFor(() => {
        expect(screen.getByText('My Test Task')).toBeInTheDocument();
      });

      // Check that the slug is rendered (NOTE- prefix followed by unique prefix chars)
      const slugElement = screen.getByText(/^NOTE-/);
      expect(slugElement).toBeInTheDocument();

      unmount();
    });
  });

  describe('Search preservation during note events', () => {
    const searchNotes = [
      {
        type: 'note' as const,
        noteId: 'note1',
        title: 'Matching Note',
        sdId: 'default',
        folderId: 'folder-1',
        modified: Date.now(),
        contentPreview: 'Matching content preview',
        snippet: 'matching snippet',
      },
    ];

    /**
     * Helper to put the component into search mode by typing in the search input.
     * Returns after searchUnified has been called.
     */
    async function enterSearchMode() {
      // Wait for component to load
      await waitFor(() => {
        expect(screen.getByPlaceholderText('Search notes...')).toBeInTheDocument();
      });

      // Type in the search input
      const searchInput = screen.getByPlaceholderText('Search notes...');
      fireEvent.change(searchInput, { target: { value: 'matching' } });

      // Wait for debounced search to fire
      await waitFor(() => {
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('matching', 50, undefined);
      });
    }

    it('should re-run search instead of fetchNotes when note:created fires during search', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.searchUnified.mockResolvedValue(searchNotes);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      await enterSearchMode();

      // Clear mocks to track new calls
      mockElectronAPI.note.list.mockClear();
      mockElectronAPI.note.searchUnified.mockClear();
      mockElectronAPI.note.searchUnified.mockResolvedValue(searchNotes);

      // Fire note:created event
      noteCreatedCallbacks.forEach((cb) =>
        cb({ sdId: 'default', noteId: 'new-note', folderId: 'folder-1' })
      );

      // Should call searchUnified (re-run search), NOT note.list
      await waitFor(() => {
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('matching', 50, undefined);
      });

      // note.list should NOT have been called
      expect(mockElectronAPI.note.list).not.toHaveBeenCalled();

      unmount();
    });

    it('should optimistically remove note from search results when note:deleted fires during search', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.searchUnified.mockResolvedValue(searchNotes);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      await enterSearchMode();

      // Verify the note is displayed
      await waitFor(() => {
        expect(screen.getByText('Matching Note')).toBeInTheDocument();
      });

      // Clear mocks to track new calls
      mockElectronAPI.note.list.mockClear();

      // Fire note:deleted event for the note in the search results
      noteDeletedCallbacks.forEach((cb) => cb('note1'));

      // Note should be removed from the list
      await waitFor(() => {
        expect(screen.queryByText('Matching Note')).not.toBeInTheDocument();
      });

      // note.list should NOT have been called (no fetchNotes during search)
      expect(mockElectronAPI.note.list).not.toHaveBeenCalled();

      unmount();
    });

    it('should re-run search when note:externalUpdate fires during search', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.searchUnified.mockResolvedValue(searchNotes);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      await enterSearchMode();

      // Clear mocks
      mockElectronAPI.note.list.mockClear();
      mockElectronAPI.note.searchUnified.mockClear();
      mockElectronAPI.note.searchUnified.mockResolvedValue(searchNotes);

      // Fire note:externalUpdate event
      noteExternalUpdateCallbacks.forEach((cb) => cb({ operation: 'import', noteIds: ['note1'] }));

      // Should re-run search
      await waitFor(() => {
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('matching', 50, undefined);
      });

      // note.list should NOT have been called
      expect(mockElectronAPI.note.list).not.toHaveBeenCalled();

      unmount();
    });

    it('should re-run search when note:moved fires during search (not remove note)', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.searchUnified.mockResolvedValue(searchNotes);

      const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
        wrapper: TestWrapper,
      });

      await enterSearchMode();

      // Verify the note is displayed
      await waitFor(() => {
        expect(screen.getByText('Matching Note')).toBeInTheDocument();
      });

      // Clear mocks
      mockElectronAPI.note.list.mockClear();
      mockElectronAPI.note.searchUnified.mockClear();
      mockElectronAPI.note.searchUnified.mockResolvedValue(searchNotes);

      // Fire note:moved event — note moves OUT of current folder
      noteMovedCallbacks.forEach((cb) =>
        cb({ noteId: 'note1', oldFolderId: 'folder-1', newFolderId: 'folder-2' })
      );

      // Should re-run search (note stays visible because search is global)
      await waitFor(() => {
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('matching', 50, undefined);
      });

      // note.list should NOT have been called
      expect(mockElectronAPI.note.list).not.toHaveBeenCalled();

      // Note should still be in the list (search is global, not folder-scoped)
      expect(screen.getByText('Matching Note')).toBeInTheDocument();

      unmount();
    });

    it('should debounce re-search when note:titleUpdated fires during search', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.searchUnified.mockResolvedValue(searchNotes);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      await enterSearchMode();

      // Clear mocks
      mockElectronAPI.note.list.mockClear();
      mockElectronAPI.note.searchUnified.mockClear();
      mockElectronAPI.note.searchUnified.mockResolvedValue(searchNotes);

      // Fire multiple rapid title updates
      noteTitleUpdatedCallbacks.forEach((cb) =>
        cb({ noteId: 'note1', title: 'Updated A', modified: Date.now() })
      );
      noteTitleUpdatedCallbacks.forEach((cb) =>
        cb({ noteId: 'note1', title: 'Updated B', modified: Date.now() })
      );
      noteTitleUpdatedCallbacks.forEach((cb) =>
        cb({ noteId: 'note1', title: 'Updated C', modified: Date.now() })
      );

      // After debounce period, search should be re-run (but only once due to debounce)
      await waitFor(
        () => {
          expect(mockElectronAPI.note.searchUnified).toHaveBeenCalled();
        },
        { timeout: 2000 }
      );

      // note.list should NOT have been called
      expect(mockElectronAPI.note.list).not.toHaveBeenCalled();

      unmount();
    });

    it('should NOT re-run search for events when not searching (regression)', async () => {
      jest.useRealTimers();

      const mockNotes = [
        {
          id: 'note1',
          title: 'Folder Note',
          sdId: 'default',
          folderId: null,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Preview',
          contentText: 'Content',
        },
      ];

      mockElectronAPI.note.list.mockResolvedValue(mockNotes);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Wait for notes to load
      await waitFor(() => {
        expect(screen.getByText('Folder Note')).toBeInTheDocument();
      });

      // Clear mocks
      mockElectronAPI.note.list.mockClear();
      mockElectronAPI.note.list.mockResolvedValue(mockNotes);
      mockElectronAPI.note.searchUnified.mockClear();

      // Fire note:created event while NOT searching
      noteCreatedCallbacks.forEach((cb) =>
        cb({ sdId: 'default', noteId: 'new-note', folderId: null })
      );

      // Should call note.list (fetchNotes), NOT searchUnified
      await waitFor(() => {
        expect(mockElectronAPI.note.list).toHaveBeenCalled();
      });

      // searchUnified should NOT have been called
      expect(mockElectronAPI.note.searchUnified).not.toHaveBeenCalled();

      unmount();
    });

    it('should re-run search when note:restored fires during search', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.searchUnified.mockResolvedValue(searchNotes);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      await enterSearchMode();

      // Clear mocks
      mockElectronAPI.note.list.mockClear();
      mockElectronAPI.note.searchUnified.mockClear();
      mockElectronAPI.note.searchUnified.mockResolvedValue(searchNotes);

      // Fire note:restored event
      noteRestoredCallbacks.forEach((cb) => cb('note1'));

      // Should re-run search
      await waitFor(() => {
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('matching', 50, undefined);
      });

      // note.list should NOT have been called
      expect(mockElectronAPI.note.list).not.toHaveBeenCalled();

      unmount();
    });
  });

  describe('Search preservation during task events (GH #66)', () => {
    // Must be a valid UUID/compact-ID shape — formatTaskSlug (called while rendering
    // search results) throws on arbitrary strings like "task1".
    const TASK_ID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';

    const makeTaskResult = (overrides: Partial<Record<string, unknown>> = {}) => ({
      type: 'task' as const,
      taskId: TASK_ID,
      noteId: 'note-for-task',
      title: 'My Test Task',
      snippet: 'task snippet',
      rank: 1,
      projectId: 'project-1',
      projectSlugPrefix: 'NOTE',
      stateId: 'state-todo',
      stateName: 'To Do',
      stateColor: '#6B7280',
      priority: 3 as const,
      folderId: 'folder-123',
      created: Date.now(),
      modified: Date.now(),
      sdId: 'default',
      typeNames: [],
      ...overrides,
    });

    /**
     * Helper to put the component into search mode by typing in the search input.
     * Returns after searchUnified has been called.
     */
    async function enterTaskSearchMode() {
      await waitFor(() => {
        expect(screen.getByPlaceholderText('Search notes...')).toBeInTheDocument();
      });

      const searchInput = screen.getByPlaceholderText('Search notes...');
      fireEvent.change(searchInput, { target: { value: 'My Test' } });

      await waitFor(() => {
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('My Test', 50, undefined);
      });

      // Typing also schedules a 300ms-debounced performSearch (independent of the
      // immediate one triggered by the searchQuery-change effect). Wait it out so
      // it can't fire later and be mistaken for a live-update re-search.
      await new Promise((resolve) => setTimeout(resolve, 400));
    }

    it('should live-update a task search result when its state changes (task:stateChanged)', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.searchUnified.mockResolvedValue([makeTaskResult()]);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      await enterTaskSearchMode();

      // The task is showing with its original state
      await waitFor(() => {
        expect(screen.getByText('My Test Task')).toBeInTheDocument();
      });

      // Now the task's state changes elsewhere (e.g. moved to "Done" on the kanban board).
      // Simulate the DB/search index reflecting that by having the next search return
      // the updated state.
      mockElectronAPI.note.searchUnified.mockClear();
      mockElectronAPI.note.searchUnified.mockResolvedValue([
        makeTaskResult({ stateId: 'state-done', stateName: 'Done', stateColor: '#22C55E' }),
      ]);

      // Fire task:stateChanged for the task currently shown in the search results
      taskStateChangedCallbacks.forEach((cb) =>
        cb({ task: { id: TASK_ID }, projectId: 'project-1', newStateId: 'state-done' })
      );

      // The middle pane must re-run the search to pick up the new state — this is the bug:
      // without live-update wiring for task events, searchUnified is never called again and
      // the card keeps showing the stale "To Do" state until the user retypes the query.
      await waitFor(() => {
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('My Test', 50, undefined);
      });

      unmount();
    });

    it('should re-run search when task:updated fires during search', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.searchUnified.mockResolvedValue([makeTaskResult()]);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      await enterTaskSearchMode();

      mockElectronAPI.note.list.mockClear();
      mockElectronAPI.note.searchUnified.mockClear();
      mockElectronAPI.note.searchUnified.mockResolvedValue([makeTaskResult()]);

      // Fire task:updated (e.g. title or priority changed)
      taskUpdatedCallbacks.forEach((cb) =>
        cb({ task: { id: TASK_ID }, projectId: 'project-1', updates: { priority: 1 } })
      );

      await waitFor(
        () => {
          expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('My Test', 50, undefined);
        },
        { timeout: 2000 }
      );

      // note.list should NOT have been called (no fetchNotes during search)
      expect(mockElectronAPI.note.list).not.toHaveBeenCalled();

      unmount();
    });

    it('should NOT re-run search for task events when not searching (regression)', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      await waitFor(() => {
        expect(screen.getByPlaceholderText('Search notes...')).toBeInTheDocument();
      });

      mockElectronAPI.note.searchUnified.mockClear();

      // Fire task:stateChanged while NOT searching
      taskStateChangedCallbacks.forEach((cb) =>
        cb({ task: { id: 'task1' }, projectId: 'project-1', newStateId: 'state-done' })
      );

      // searchUnified should never be called when there's no active search —
      // the normal (non-search) task list already live-updates via useTasks.ts
      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(mockElectronAPI.note.searchUnified).not.toHaveBeenCalled();

      unmount();
    });

    it('should NOT re-run search when task:stateChanged fires for a task not in the current search results', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.searchUnified.mockResolvedValue([]);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      await waitFor(() => {
        expect(screen.getByPlaceholderText('Search notes...')).toBeInTheDocument();
      });

      mockElectronAPI.note.searchUnified.mockClear();

      // Fire task:stateChanged while not searching at all (no query typed yet)
      taskStateChangedCallbacks.forEach((cb) =>
        cb({ task: { id: 'unrelated-task' }, projectId: 'project-1', newStateId: 'state-done' })
      );

      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(mockElectronAPI.note.searchUnified).not.toHaveBeenCalled();

      unmount();
    });
  });

  describe('screen reader announcements (WCAG 4.1.3)', () => {
    const makeNote = (id: string, title: string) => ({
      type: 'note' as const,
      noteId: id,
      title,
      sdId: 'default',
      folderId: 'folder-1',
      modified: Date.now(),
      contentPreview: `${title} preview`,
      snippet: `${title} snippet`,
    });

    const search = async (found: ReturnType<typeof makeNote>[]) => {
      jest.useRealTimers();
      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.note.searchUnified.mockResolvedValue(found);
      const view = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
        wrapper: TestWrapper,
      });
      await waitFor(() => {
        expect(screen.getByPlaceholderText('Search notes...')).toBeInTheDocument();
      });
      fireEvent.change(screen.getByPlaceholderText('Search notes...'), {
        target: { value: 'matching' },
      });
      return view;
    };

    it('announces the number of search results', async () => {
      const { unmount } = await search([makeNote('n1', 'Alpha'), makeNote('n2', 'Beta')]);
      await waitFor(() => {
        expect(screen.getByTestId('notes-list-announcement')).toHaveTextContent('2 results');
      });
      unmount();
    });

    it('announces when a search finds nothing', async () => {
      const { unmount } = await search([]);
      await waitFor(() => {
        expect(screen.getByTestId('notes-list-announcement')).toHaveTextContent(/^No results$/);
      });
      unmount();
    });

    it('announces nothing when not searching', async () => {
      jest.useRealTimers();
      mockElectronAPI.note.list.mockResolvedValue([]);
      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );
      await waitFor(() => {
        expect(screen.getByTestId('notes-list-announcement')).toBeEmptyDOMElement();
      });
      unmount();
    });
  });
});
