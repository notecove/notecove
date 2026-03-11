/**
 * NotesListPanel Component Tests
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotesListPanel } from '../NotesListPanel';
import { mockElectronAPI, defaultProps, TestWrapper, setupMocks } from './test-utils';

describe('NotesListPanel', () => {
  beforeEach(() => {
    setupMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should show loading state initially', () => {
    // Use fake timers for this synchronous check
    jest.useFakeTimers();
    const { unmount } = render(<NotesListPanel {...defaultProps} />, { wrapper: TestWrapper });
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    unmount();
    jest.useRealTimers();
  });

  it('should show "No items" when folder is empty (all-notes view)', async () => {
    // Use real timers for this test (same pattern as other async tests in this file)
    jest.useRealTimers();

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for the loading state to clear and empty message to appear
    await waitFor(
      () => {
        expect(screen.queryByText('Loading...')).not.toBeInTheDocument();
      },
      { timeout: 5000 }
    );

    // Now the empty state should be visible - "No items" because viewFilter defaults to 'all'
    await waitFor(
      () => {
        expect(screen.getByText('No items in this folder')).toBeInTheDocument();
      },
      { timeout: 2000 }
    );

    unmount();
  }, 10000);

  it('should display notes list when notes are available', async () => {
    // Use real timers for this test
    jest.useRealTimers();

    const mockNotes = [
      {
        id: 'note1',
        title: 'Test Note 1',
        sdId: 'default',
        folderId: null,
        created: Date.now() - 100000,
        modified: Date.now() - 10000,
        deleted: false,
        contentPreview: 'This is a test note preview',
        contentText: 'This is a test note content',
      },
      {
        id: 'note2',
        title: 'Test Note 2',
        sdId: 'default',
        folderId: null,
        created: Date.now() - 200000,
        modified: Date.now() - 20000,
        deleted: false,
        contentPreview: 'Another test note',
        contentText: 'Another test note content',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    await waitFor(() => {
      expect(screen.getByText('Notes (2)')).toBeInTheDocument();
    });

    expect(screen.getByText('Test Note 1')).toBeInTheDocument();
    expect(screen.getByText('Test Note 2')).toBeInTheDocument();
    expect(screen.getByText('This is a test note preview')).toBeInTheDocument();

    unmount();
  });

  it('should show "Untitled Note" for notes without title', async () => {
    // Use real timers for this test
    jest.useRealTimers();

    const mockNotes = [
      {
        id: 'note1',
        title: '',
        sdId: 'default',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        contentPreview: 'Note with no title',
        contentText: 'Note with no title content',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    await waitFor(() => {
      expect(screen.getByText('Untitled Note')).toBeInTheDocument();
    });

    unmount();
  });

  it('should call note.list with folder ID when folder is selected', async () => {
    // Use real timers for this test
    jest.useRealTimers();

    const folderId = 'folder123';
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'selectedFolderId') return Promise.resolve(folderId);
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });
    mockElectronAPI.note.list.mockResolvedValue([]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId={folderId} />, {
      wrapper: TestWrapper,
    });

    await waitFor(() => {
      expect(mockElectronAPI.note.list).toHaveBeenCalledWith('default', folderId, undefined);
    });

    unmount();
  });

  it('should call note.list without folder ID for all-notes', async () => {
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });
    mockElectronAPI.note.list.mockResolvedValue([]);

    render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    await waitFor(() => {
      expect(mockElectronAPI.note.list).toHaveBeenCalledWith('default', undefined, undefined);
    });
  });

  it('should select a note when clicked', async () => {
    // Use real timers for this test to avoid async issues
    jest.useRealTimers();

    const mockNotes = [
      {
        id: 'note1',
        title: 'Test Note',
        sdId: 'default',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        contentPreview: 'Preview text',
        contentText: 'Content text',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.appState.get.mockImplementation((key) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'selectedNoteId') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const onNoteSelect = jest.fn();
    const { getByText, unmount } = render(
      <NotesListPanel {...defaultProps} selectedFolderId="all-notes" onNoteSelect={onNoteSelect} />,
      { wrapper: TestWrapper }
    );

    await waitFor(() => {
      expect(getByText('Test Note')).toBeInTheDocument();
    });

    // Click the note - MUI ListItemButton is a div with role="button"
    const noteButton = getByText('Test Note').closest('[role="button"]');
    if (noteButton) {
      (noteButton as HTMLElement).click();
    }

    await waitFor(() => {
      expect(onNoteSelect).toHaveBeenCalledWith('note1');
    });

    // Clean up - unmount to stop polling interval
    unmount();
  });

  it('should create a note when plus button is clicked', async () => {
    // Use real timers for this test to avoid async issues
    jest.useRealTimers();

    mockElectronAPI.appState.get.mockImplementation((key) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'selectedNoteId') return Promise.resolve(null);
      return Promise.resolve(null);
    });
    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.note.create.mockResolvedValue('new-note-id');

    const onNoteSelect = jest.fn();
    const { getByTitle, unmount } = render(
      <NotesListPanel {...defaultProps} selectedFolderId="all-notes" onNoteSelect={onNoteSelect} />,
      { wrapper: TestWrapper }
    );

    await waitFor(() => {
      expect(getByTitle('Create note')).toBeInTheDocument();
    });

    // Click the create button
    const createButton = getByTitle('Create note');
    createButton.click();

    await waitFor(() => {
      expect(mockElectronAPI.note.create).toHaveBeenCalledWith('default', '', '');
      expect(onNoteSelect).toHaveBeenCalledWith('new-note-id');
    });

    // Clean up - unmount to stop polling interval
    unmount();
  });

  it('should display folder path for notes in folders', async () => {
    jest.useRealTimers();

    const mockFolders = [
      { id: 'folder1', name: 'Projects', parentId: null, deleted: false },
      { id: 'folder2', name: 'Work', parentId: 'folder1', deleted: false },
    ];

    const mockNotes = [
      {
        id: 'note1',
        title: 'Note in subfolder',
        sdId: 'default',
        folderId: 'folder2', // Note is in "Work" folder which is child of "Projects"
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Preview text',
        contentText: 'Content text',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.folder.list.mockResolvedValue(mockFolders);
    mockElectronAPI.folder.listAll.mockResolvedValue([
      {
        sdId: 'default',
        sdName: 'Personal',
        folders: mockFolders.map((f) => ({ ...f, sdId: 'default', order: 0 })),
      },
    ]);
    mockElectronAPI.appState.get.mockImplementation((key) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for the note to appear first (component loaded)
    await waitFor(() => {
      expect(screen.getByText('Note in subfolder')).toBeInTheDocument();
    });

    // Wait for the folder path to appear (context loaded)
    // Note: SD name is NOT included for notes in the active SD
    await waitFor(
      () => {
        expect(screen.getByText('Projects / Work')).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    unmount();
  });

  it('should not display folder path for notes in root', async () => {
    jest.useRealTimers();

    const mockNotes = [
      {
        id: 'note1',
        title: 'Note in root',
        sdId: 'default',
        folderId: null, // Note is in root (no folder)
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Preview text',
        contentText: 'Content text',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.folder.list.mockResolvedValue([]);
    mockElectronAPI.folder.listAll.mockResolvedValue([
      {
        sdId: 'default',
        sdName: 'Personal',
        folders: [],
      },
    ]);
    mockElectronAPI.appState.get.mockImplementation((key) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const { unmount, container } = render(
      <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
      { wrapper: TestWrapper }
    );

    // Wait for the note to appear
    await waitFor(() => {
      expect(screen.getByText('Note in root')).toBeInTheDocument();
    });

    // Give context time to load (even though no folders to display)
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Check that no folder icon is present (folder path not displayed)
    const folderIcons = container.querySelectorAll('[data-testid="FolderIcon"]');
    expect(folderIcons.length).toBe(0);

    unmount();
  });

  it('should display time only for notes modified today', async () => {
    jest.useRealTimers();

    // Create a timestamp for today
    const now = new Date();
    const todayTimestamp = now.getTime();

    const mockNotes = [
      {
        id: 'note1',
        title: 'Note modified today',
        sdId: 'default',
        folderId: null,
        created: todayTimestamp - 3600000, // 1 hour ago
        modified: todayTimestamp,
        deleted: false,
        pinned: false,
        contentPreview: 'Preview text',
        contentText: 'Content text',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.folder.list.mockResolvedValue([]);
    mockElectronAPI.appState.get.mockImplementation((key) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for the note to appear
    await waitFor(() => {
      expect(screen.getByText('Note modified today')).toBeInTheDocument();
    });

    // Get the expected time format (locale-based, time only)
    const expectedTime = new Date(todayTimestamp).toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });

    // Check that the time is displayed (not relative like "5m ago")
    expect(screen.getByText(expectedTime)).toBeInTheDocument();

    unmount();
  });

  it('should display full date and time for notes not modified today', async () => {
    jest.useRealTimers();

    // Create a timestamp for yesterday
    const now = new Date();
    const yesterdayTimestamp = now.getTime() - 86400000; // 24 hours ago

    const mockNotes = [
      {
        id: 'note1',
        title: 'Note modified yesterday',
        sdId: 'default',
        folderId: null,
        created: yesterdayTimestamp - 3600000,
        modified: yesterdayTimestamp,
        deleted: false,
        pinned: false,
        contentPreview: 'Preview text',
        contentText: 'Content text',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.folder.list.mockResolvedValue([]);
    mockElectronAPI.appState.get.mockImplementation((key) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for the note to appear
    await waitFor(() => {
      expect(screen.getByText('Note modified yesterday')).toBeInTheDocument();
    });

    // Get the expected date+time format (locale-based)
    const expectedDateTime = new Date(yesterdayTimestamp).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });

    // Check that the full date+time is displayed (not relative like "1d ago")
    expect(screen.getByText(expectedDateTime)).toBeInTheDocument();

    unmount();
  });

  // Clear search on folder selection tests are in NotesListPanel.search.test.tsx
  // SD Deletion Handling tests are in NotesListPanel.sddeletion.test.tsx
  // Note Move Handling tests are in NotesListPanel.notemove.test.tsx
  // Task Integration tests are in NotesListPanel.tasks.test.tsx
  // Date Filter tests are in NotesListPanel.datefilter.test.tsx
  // Search tests are in NotesListPanel.search.test.tsx
});
