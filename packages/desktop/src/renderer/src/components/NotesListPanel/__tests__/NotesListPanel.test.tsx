/**
 * NotesListPanel Component Tests
 */

import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotesListPanel } from '../NotesListPanel';
import { StorageDirectoryProvider } from '../../../contexts/StorageDirectoryContext';

// Mock i18n
jest.mock('../../../i18n', () => ({}));

// No-op function for mock return values

const noop = () => {};

// Store for folder.onSelected callbacks so tests can trigger them
let folderSelectedCallbacks: ((folderId: string) => void)[] = [];

// Store for note event callbacks so tests can trigger them
let noteCreatedCallbacks: ((data: {
  sdId: string;
  noteId: string;
  folderId: string | null;
}) => void)[] = [];
let noteDeletedCallbacks: ((noteId: string) => void)[] = [];
let noteRestoredCallbacks: ((noteId: string) => void)[] = [];
let noteExternalUpdateCallbacks: ((data: { operation: string; noteIds: string[] }) => void)[] = [];
let noteTitleUpdatedCallbacks: ((data: {
  noteId: string;
  title: string;
  modified: number;
  contentPreview?: string;
}) => void)[] = [];

// Mock window.electronAPI
const mockElectronAPI = {
  sd: {
    list: jest.fn().mockResolvedValue([{ id: 'default', name: 'Personal', path: '/path/to/sd' }]),
    onUpdated: jest.fn().mockReturnValue(noop),
  },
  note: {
    list: jest.fn().mockResolvedValue([]),
    create: jest.fn().mockResolvedValue('new-note-id'),
    search: jest.fn().mockResolvedValue([]),
    searchUnified: jest.fn().mockResolvedValue([]),
    restore: jest.fn().mockResolvedValue(undefined),
    permanentDelete: jest.fn().mockResolvedValue(undefined),
    duplicate: jest.fn().mockResolvedValue('new-note-id'),
    togglePin: jest.fn().mockResolvedValue(undefined),
    onCreated: jest.fn().mockReturnValue(noop),
    onDeleted: jest.fn().mockReturnValue(noop),
    onRestored: jest.fn().mockReturnValue(noop),
    onPermanentDeleted: jest.fn().mockReturnValue(noop),
    onExternalUpdate: jest.fn().mockReturnValue(noop),
    onTitleUpdated: jest.fn().mockReturnValue(noop),
    onPinned: jest.fn().mockReturnValue(noop),
    onMoved: jest.fn().mockReturnValue(noop),
    onModifiedUpdated: jest.fn().mockReturnValue(noop),
  },
  folder: {
    list: jest.fn().mockResolvedValue([]),
    listAll: jest.fn().mockResolvedValue([
      {
        sdId: 'default',
        sdName: 'Personal',
        folders: [
          {
            id: 'folder-123',
            name: 'Projects',
            parentId: null,
            sdId: 'default',
            order: 0,
            deleted: false,
          },
          {
            id: 'folder-456',
            name: 'Archive',
            parentId: null,
            sdId: 'default',
            order: 1,
            deleted: false,
          },
          {
            id: 'folder-789',
            name: 'Work',
            parentId: 'folder-123',
            sdId: 'default',
            order: 0,
            deleted: false,
          },
        ],
      },
    ]),
    onSelected: jest.fn().mockImplementation((callback: (folderId: string) => void) => {
      folderSelectedCallbacks.push(callback);
      return () => {
        folderSelectedCallbacks = folderSelectedCallbacks.filter((cb) => cb !== callback);
      };
    }),
  },
  tag: {
    getAll: jest.fn().mockResolvedValue([]),
    getNotesWithTags: jest.fn().mockResolvedValue([]),
  },
  appState: {
    get: jest.fn().mockImplementation((key: string) => {
      if (key === 'searchQuery') return Promise.resolve(null);
      if (key === 'selectedFolderId') return Promise.resolve(null);
      if (key === 'selectedTags') return Promise.resolve([]);
      return Promise.resolve(null);
    }),
    set: jest.fn().mockResolvedValue(undefined),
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
  task: {
    list: jest.fn().mockResolvedValue([]),
    create: jest.fn(),
    onCreated: jest.fn().mockReturnValue(noop),
    onUpdated: jest.fn().mockReturnValue(noop),
    onDeleted: jest.fn().mockReturnValue(noop),
    onPermanentDeleted: jest.fn().mockReturnValue(noop),
  },
  project: {
    list: jest.fn().mockResolvedValue([]),
    getStates: jest.fn().mockResolvedValue([]),
    onCreated: jest.fn().mockReturnValue(noop),
    onUpdated: jest.fn().mockReturnValue(noop),
    onDeleted: jest.fn().mockReturnValue(noop),
    onStateAdded: jest.fn().mockReturnValue(noop),
    onStateUpdated: jest.fn().mockReturnValue(noop),
    onStateRemoved: jest.fn().mockReturnValue(noop),
    onStatesReordered: jest.fn().mockReturnValue(noop),
  },
};

// Store for sd.onUpdated callbacks so tests can trigger them
let sdUpdatedCallbacks: ((data: { operation: string; sdId: string }) => void)[] = [];

// Store for note.onMoved callbacks so tests can trigger them
let noteMovedCallbacks: ((data: {
  noteId: string;
  oldFolderId: string | null;
  newFolderId: string;
}) => void)[] = [];

Object.defineProperty(window, 'electronAPI', {
  value: mockElectronAPI,
  writable: true,
});

// Default props for tests (selectedFolderId is now required)
const defaultProps = {
  selectedNoteId: null as string | null,
  onNoteSelect: jest.fn(),
  activeSdId: 'default',
  selectedFolderId: null as string | null,
};

// Wrapper component to provide StorageDirectoryContext for all tests
function TestWrapper({ children }: { children: React.ReactNode }) {
  return <StorageDirectoryProvider>{children}</StorageDirectoryProvider>;
}

describe('NotesListPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Don't use fake timers by default - it causes issues with async component logic
    folderSelectedCallbacks = [];
    sdUpdatedCallbacks = [];
    noteMovedCallbacks = [];
    noteCreatedCallbacks = [];
    noteDeletedCallbacks = [];
    noteRestoredCallbacks = [];
    noteExternalUpdateCallbacks = [];
    noteTitleUpdatedCallbacks = [];
    defaultProps.onNoteSelect.mockClear();

    // Ensure window.electronAPI is set to our mock (in case another test file modified it)
    (window as unknown as { electronAPI: typeof mockElectronAPI }).electronAPI = mockElectronAPI;

    // Reset default mock implementations after clearAllMocks
    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.note.create.mockResolvedValue('new-note-id');
    mockElectronAPI.note.search.mockResolvedValue([]);
    mockElectronAPI.note.searchUnified.mockResolvedValue([]);
    mockElectronAPI.note.restore.mockResolvedValue(undefined);
    mockElectronAPI.note.permanentDelete.mockResolvedValue(undefined);
    mockElectronAPI.note.duplicate.mockResolvedValue('new-note-id');
    mockElectronAPI.note.togglePin.mockResolvedValue(undefined);
    mockElectronAPI.note.onCreated.mockReturnValue(noop);
    mockElectronAPI.note.onDeleted.mockReturnValue(noop);
    mockElectronAPI.note.onRestored.mockReturnValue(noop);
    mockElectronAPI.note.onPermanentDeleted.mockReturnValue(noop);
    mockElectronAPI.note.onExternalUpdate.mockReturnValue(noop);
    mockElectronAPI.note.onTitleUpdated.mockReturnValue(noop);
    mockElectronAPI.note.onPinned.mockReturnValue(noop);
    mockElectronAPI.note.onModifiedUpdated.mockReturnValue(noop);
    mockElectronAPI.folder.list.mockResolvedValue([]);
    mockElectronAPI.folder.listAll.mockResolvedValue([
      {
        sdId: 'default',
        sdName: 'Personal',
        folders: [
          {
            id: 'folder-123',
            name: 'Projects',
            parentId: null,
            sdId: 'default',
            order: 0,
            deleted: false,
          },
          {
            id: 'folder-456',
            name: 'Archive',
            parentId: null,
            sdId: 'default',
            order: 1,
            deleted: false,
          },
          {
            id: 'folder-789',
            name: 'Work',
            parentId: 'folder-123',
            sdId: 'default',
            order: 0,
            deleted: false,
          },
        ],
      },
    ]);
    mockElectronAPI.sd.list.mockResolvedValue([
      { id: 'default', name: 'Personal', path: '/path/to/sd' },
    ]);
    mockElectronAPI.tag.getAll.mockResolvedValue([]);
    mockElectronAPI.tag.getNotesWithTags.mockResolvedValue([]);
    mockElectronAPI.appState.set.mockResolvedValue(undefined);
    mockElectronAPI.task.list.mockResolvedValue([]);
    mockElectronAPI.task.onCreated.mockReturnValue(noop);
    mockElectronAPI.task.onUpdated.mockReturnValue(noop);
    mockElectronAPI.task.onDeleted.mockReturnValue(noop);
    mockElectronAPI.project.list.mockResolvedValue([]);
    mockElectronAPI.project.getStates.mockResolvedValue([]);
    mockElectronAPI.project.onCreated.mockReturnValue(noop);
    mockElectronAPI.project.onUpdated.mockReturnValue(noop);
    mockElectronAPI.project.onDeleted.mockReturnValue(noop);
    mockElectronAPI.project.onStateAdded.mockReturnValue(noop);
    mockElectronAPI.project.onStateUpdated.mockReturnValue(noop);
    mockElectronAPI.project.onStateRemoved.mockReturnValue(noop);
    mockElectronAPI.project.onStatesReordered.mockReturnValue(noop);
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'searchQuery') return Promise.resolve(null);
      if (key === 'selectedFolderId') return Promise.resolve(null);
      if (key === 'selectedTags') return Promise.resolve([]);
      return Promise.resolve(null);
    });

    // Set up folder.onSelected to capture callbacks
    mockElectronAPI.folder.onSelected.mockImplementation((callback: (folderId: string) => void) => {
      folderSelectedCallbacks.push(callback);
      return () => {
        folderSelectedCallbacks = folderSelectedCallbacks.filter((cb) => cb !== callback);
      };
    });

    // Set up sd.onUpdated to capture callbacks
    mockElectronAPI.sd.onUpdated.mockImplementation(
      (callback: (data: { operation: string; sdId: string }) => void) => {
        sdUpdatedCallbacks.push(callback);
        return () => {
          sdUpdatedCallbacks = sdUpdatedCallbacks.filter((cb) => cb !== callback);
        };
      }
    );

    // Set up note.onMoved to capture callbacks
    mockElectronAPI.note.onMoved.mockImplementation(
      (
        callback: (data: {
          noteId: string;
          oldFolderId: string | null;
          newFolderId: string;
        }) => void
      ) => {
        noteMovedCallbacks.push(callback);
        return () => {
          noteMovedCallbacks = noteMovedCallbacks.filter((cb) => cb !== callback);
        };
      }
    );

    // Set up note.onCreated to capture callbacks
    mockElectronAPI.note.onCreated.mockImplementation(
      (callback: (data: { sdId: string; noteId: string; folderId: string | null }) => void) => {
        noteCreatedCallbacks.push(callback);
        return () => {
          noteCreatedCallbacks = noteCreatedCallbacks.filter((cb) => cb !== callback);
        };
      }
    );

    // Set up note.onDeleted to capture callbacks
    mockElectronAPI.note.onDeleted.mockImplementation((callback: (noteId: string) => void) => {
      noteDeletedCallbacks.push(callback);
      return () => {
        noteDeletedCallbacks = noteDeletedCallbacks.filter((cb) => cb !== callback);
      };
    });

    // Set up note.onRestored to capture callbacks
    mockElectronAPI.note.onRestored.mockImplementation((callback: (noteId: string) => void) => {
      noteRestoredCallbacks.push(callback);
      return () => {
        noteRestoredCallbacks = noteRestoredCallbacks.filter((cb) => cb !== callback);
      };
    });

    // Set up note.onExternalUpdate to capture callbacks
    mockElectronAPI.note.onExternalUpdate.mockImplementation(
      (callback: (data: { operation: string; noteIds: string[] }) => void) => {
        noteExternalUpdateCallbacks.push(callback);
        return () => {
          noteExternalUpdateCallbacks = noteExternalUpdateCallbacks.filter((cb) => cb !== callback);
        };
      }
    );

    // Set up note.onTitleUpdated to capture callbacks
    mockElectronAPI.note.onTitleUpdated.mockImplementation(
      (
        callback: (data: {
          noteId: string;
          title: string;
          modified: number;
          contentPreview?: string;
        }) => void
      ) => {
        noteTitleUpdatedCallbacks.push(callback);
        return () => {
          noteTitleUpdatedCallbacks = noteTitleUpdatedCallbacks.filter((cb) => cb !== callback);
        };
      }
    );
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
      expect(mockElectronAPI.note.list).toHaveBeenCalledWith('default', folderId);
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
      expect(mockElectronAPI.note.list).toHaveBeenCalledWith('default');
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

  describe('SD Deletion Handling', () => {
    it('should clear notes list when viewing deleted SD', async () => {
      jest.useRealTimers();

      const mockNotes = [
        {
          id: 'note1',
          title: 'Test Note',
          sdId: 'sd-to-delete',
          folderId: null,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Test content',
          contentText: 'Test content text',
        },
      ];

      mockElectronAPI.note.list.mockResolvedValue(mockNotes);
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedFolderId') return Promise.resolve('all-notes');
        if (key === 'searchQuery') return Promise.resolve(null);
        return Promise.resolve(null);
      });

      render(
        <NotesListPanel {...defaultProps} activeSdId="sd-to-delete" selectedFolderId="all-notes" />
      );

      // Wait for notes to load
      await waitFor(() => {
        expect(screen.getByText('Test Note')).toBeInTheDocument();
      });

      // Simulate SD deletion
      sdUpdatedCallbacks.forEach((cb) => {
        cb({ operation: 'delete', sdId: 'sd-to-delete' });
      });

      // Notes should be cleared
      await waitFor(() => {
        expect(screen.queryByText('Test Note')).not.toBeInTheDocument();
      });
    });

    it('should not clear notes when different SD is deleted', async () => {
      jest.useRealTimers();

      const mockNotes = [
        {
          id: 'note1',
          title: 'Test Note',
          sdId: 'my-sd',
          folderId: null,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Test content',
          contentText: 'Test content text',
        },
      ];

      mockElectronAPI.note.list.mockResolvedValue(mockNotes);
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedFolderId') return Promise.resolve('all-notes');
        if (key === 'searchQuery') return Promise.resolve(null);
        return Promise.resolve(null);
      });

      render(<NotesListPanel {...defaultProps} activeSdId="my-sd" selectedFolderId="all-notes" />, {
        wrapper: TestWrapper,
      });

      // Wait for notes to load
      await waitFor(() => {
        expect(screen.getByText('Test Note')).toBeInTheDocument();
      });

      // Simulate a DIFFERENT SD being deleted
      sdUpdatedCallbacks.forEach((cb) => {
        cb({ operation: 'delete', sdId: 'other-sd' });
      });

      // Wait a bit and verify notes are still there
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(screen.getByText('Test Note')).toBeInTheDocument();
    });
  });

  describe('Note Move Handling in All Notes view', () => {
    it('should keep note in list when moved to a folder while viewing All Notes', async () => {
      jest.useRealTimers();

      const mockFolders = [{ id: 'folder1', name: 'Projects', parentId: null, deleted: false }];

      const mockNotes = [
        {
          id: 'note1',
          title: 'Test Note',
          sdId: 'default',
          folderId: null, // Note starts in root
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Test content',
          contentText: 'Test content text',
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
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedFolderId') return Promise.resolve('all-notes');
        if (key === 'searchQuery') return Promise.resolve(null);
        return Promise.resolve(null);
      });

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Wait for note to load
      await waitFor(() => {
        expect(screen.getByText('Test Note')).toBeInTheDocument();
      });

      // Simulate note being moved to a folder
      noteMovedCallbacks.forEach((cb) => {
        cb({ noteId: 'note1', oldFolderId: null, newFolderId: 'folder1' });
      });

      // Note should still be in the list (not removed)
      await waitFor(() => {
        expect(screen.getByText('Test Note')).toBeInTheDocument();
      });

      unmount();
    });

    it('should update folder path display when note is moved to a folder', async () => {
      jest.useRealTimers();

      const mockFolders = [{ id: 'folder1', name: 'Projects', parentId: null, deleted: false }];

      const mockNotes = [
        {
          id: 'note1',
          title: 'Test Note',
          sdId: 'default',
          folderId: null, // Note starts in root (no folder)
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Test content',
          contentText: 'Test content text',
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
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedFolderId') return Promise.resolve('all-notes');
        if (key === 'searchQuery') return Promise.resolve(null);
        return Promise.resolve(null);
      });

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Wait for note to load
      await waitFor(() => {
        expect(screen.getByText('Test Note')).toBeInTheDocument();
      });

      // Wait for context to load
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Initially no folder path should be displayed
      expect(screen.queryByText('Projects')).not.toBeInTheDocument();

      // Simulate note being moved to the Projects folder
      noteMovedCallbacks.forEach((cb) => {
        cb({ noteId: 'note1', oldFolderId: null, newFolderId: 'folder1' });
      });

      // Folder path should now be displayed
      await waitFor(
        () => {
          expect(screen.getByText('Projects')).toBeInTheDocument();
        },
        { timeout: 3000 }
      );

      unmount();
    });

    it('should clear folder path when note is moved back to root', async () => {
      jest.useRealTimers();

      const mockFolders = [{ id: 'folder1', name: 'Projects', parentId: null, deleted: false }];

      const mockNotes = [
        {
          id: 'note1',
          title: 'Test Note',
          sdId: 'default',
          folderId: 'folder1', // Note starts in a folder
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Test content',
          contentText: 'Test content text',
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
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedFolderId') return Promise.resolve('all-notes');
        if (key === 'searchQuery') return Promise.resolve(null);
        return Promise.resolve(null);
      });

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Wait for note to load with folder path
      await waitFor(() => {
        expect(screen.getByText('Test Note')).toBeInTheDocument();
      });

      // Wait for context to load and folder path to appear
      await waitFor(
        () => {
          expect(screen.getByText('Projects')).toBeInTheDocument();
        },
        { timeout: 3000 }
      );

      // Simulate note being moved back to root (null folderId, empty string in event)
      noteMovedCallbacks.forEach((cb) => {
        cb({ noteId: 'note1', oldFolderId: 'folder1', newFolderId: '' });
      });

      // Folder path should be cleared
      await waitFor(() => {
        expect(screen.queryByText('Projects')).not.toBeInTheDocument();
      });

      unmount();
    });

    it('should update folder path when note is moved between folders', async () => {
      jest.useRealTimers();

      const mockFolders = [
        { id: 'folder1', name: 'Projects', parentId: null, deleted: false },
        { id: 'folder2', name: 'Archive', parentId: null, deleted: false },
      ];

      const mockNotes = [
        {
          id: 'note1',
          title: 'Test Note',
          sdId: 'default',
          folderId: 'folder1', // Note starts in Projects folder
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Test content',
          contentText: 'Test content text',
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
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedFolderId') return Promise.resolve('all-notes');
        if (key === 'searchQuery') return Promise.resolve(null);
        return Promise.resolve(null);
      });

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Wait for note to load
      await waitFor(() => {
        expect(screen.getByText('Test Note')).toBeInTheDocument();
      });

      // Wait for context to load and initial folder path to appear
      await waitFor(
        () => {
          expect(screen.getByText('Projects')).toBeInTheDocument();
        },
        { timeout: 3000 }
      );

      // Simulate note being moved to Archive folder
      noteMovedCallbacks.forEach((cb) => {
        cb({ noteId: 'note1', oldFolderId: 'folder1', newFolderId: 'folder2' });
      });

      // Folder path should update to Archive
      await waitFor(() => {
        expect(screen.queryByText('Projects')).not.toBeInTheDocument();
        expect(screen.getByText('Archive')).toBeInTheDocument();
      });

      unmount();
    });

    it('should keep note in list when viewing all-notes:sdId variant', async () => {
      jest.useRealTimers();

      const mockFolders = [{ id: 'folder1', name: 'Projects', parentId: null, deleted: false }];

      const mockNotes = [
        {
          id: 'note1',
          title: 'Test Note',
          sdId: 'sd-123',
          folderId: null,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Test content',
          contentText: 'Test content text',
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
      mockElectronAPI.sd.list.mockResolvedValue([
        { id: 'sd-123', name: 'Test SD', path: '/path/to/sd-123' },
      ]);
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedFolderId') return Promise.resolve('all-notes:sd-123');
        if (key === 'searchQuery') return Promise.resolve(null);
        return Promise.resolve(null);
      });

      const { unmount } = render(
        <NotesListPanel
          {...defaultProps}
          activeSdId="sd-123"
          selectedFolderId="all-notes:sd-123"
        />,
        { wrapper: TestWrapper }
      );

      // Wait for note to load
      await waitFor(() => {
        expect(screen.getByText('Test Note')).toBeInTheDocument();
      });

      // Wait for context to load
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Simulate note being moved to a folder
      noteMovedCallbacks.forEach((cb) => {
        cb({ noteId: 'note1', oldFolderId: null, newFolderId: 'folder1' });
      });

      // Note should still be in the list
      await waitFor(() => {
        expect(screen.getByText('Test Note')).toBeInTheDocument();
      });

      // And folder path should be displayed
      await waitFor(
        () => {
          expect(screen.getByText('Projects')).toBeInTheDocument();
        },
        { timeout: 3000 }
      );

      unmount();
    });
  });

  describe('Task Integration', () => {
    // Use a valid UUID format for task ID
    const mockTaskId = '12345678-1234-1234-1234-123456789abc';
    const mockTask = {
      id: mockTaskId,
      title: 'Test Task',
      sdId: 'default',
      folderId: 'folder-1',
      created: Date.now() - 100000,
      modified: Date.now() - 10000,
      deleted: false,
      pinned: false,
      projectId: 'project-1',
      stateId: 'state-1',
      priority: 3 as const,
      typeId: 'type-1',
      color: 'red' as const,
      parentTaskId: null,
      contentPreview: 'Task description preview',
      stateName: 'In Progress',
      stateColor: '#0000ff',
      isTerminal: false,
      typeName: 'Bug',
      childCount: 0,
      hasUncompletedBlockers: false,
      projectSlugPrefix: 'TEST',
    };

    it('should display tasks alongside notes for regular folders', async () => {
      jest.useRealTimers();

      const mockNotes = [
        {
          id: 'note1',
          title: 'Test Note',
          sdId: 'default',
          folderId: 'folder-1',
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Note preview',
          contentText: 'Note content',
        },
      ];

      mockElectronAPI.note.list.mockResolvedValue(mockNotes);
      mockElectronAPI.task.list.mockResolvedValue([mockTask]);

      const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
        wrapper: TestWrapper,
      });

      // Wait for notes and tasks to load
      await waitFor(() => {
        expect(screen.getByText('Test Note')).toBeInTheDocument();
      });

      // Task should also be visible
      await waitFor(() => {
        expect(screen.getByText('Test Task')).toBeInTheDocument();
      });

      unmount();
    });

    it('should show view filter toggle for regular folders', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.task.list.mockResolvedValue([]);

      const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
        wrapper: TestWrapper,
      });

      // Wait for component to load
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /show all/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /show notes only/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /show tasks only/i })).toBeInTheDocument();
      });

      unmount();
    });

    it('should show view filter for all-notes folder', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.task.list.mockResolvedValue([]);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Wait for component to load - view filter should be visible for all-notes
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: /show all/i })).toBeInTheDocument();
      });

      unmount();
    });

    it('should show view filter for recently-deleted folder', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.task.list.mockResolvedValue([]);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="recently-deleted" />,
        { wrapper: TestWrapper }
      );

      // Wait for component to load - view filter should be visible for recently-deleted (like all-notes)
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: /show all/i })).toBeInTheDocument();
      });

      unmount();
    });

    it('should fetch deleted tasks for recently-deleted folder', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.task.list.mockClear();

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="recently-deleted" />,
        { wrapper: TestWrapper }
      );

      // Wait for component to load
      await waitFor(() => {
        expect(mockElectronAPI.note.list).toHaveBeenCalled();
      });

      // Task.list should be called with deleted filter for recently-deleted folder
      expect(mockElectronAPI.task.list).toHaveBeenCalledWith({ sdId: 'default', deleted: true });

      unmount();
    });

    it('should fetch all tasks for all-notes folder', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.task.list.mockResolvedValue([mockTask]);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Wait for component to load
      await waitFor(() => {
        expect(mockElectronAPI.note.list).toHaveBeenCalled();
      });

      // Task.list should be called with sdId filter for all-notes view
      await waitFor(() => {
        expect(mockElectronAPI.task.list).toHaveBeenCalledWith({ sdId: 'default' });
      });

      unmount();
    });

    it('should call onTaskSelect when task is clicked', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.task.list.mockResolvedValue([mockTask]);

      const onTaskSelect = jest.fn();
      const { unmount } = render(
        <NotesListPanel
          {...defaultProps}
          selectedFolderId="folder-1"
          onTaskSelect={onTaskSelect}
        />,
        { wrapper: TestWrapper }
      );

      // Wait for task to load
      await waitFor(() => {
        expect(screen.getByText('Test Task')).toBeInTheDocument();
      });

      // Click the task card
      const taskCard = screen.getByTestId(`task-card-${mockTaskId}`);
      taskCard.click();

      await waitFor(() => {
        expect(onTaskSelect).toHaveBeenCalledWith(mockTaskId);
      });

      unmount();
    });

    it('should clear note selection when task is clicked', async () => {
      jest.useRealTimers();

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.task.list.mockResolvedValue([mockTask]);

      const onNoteSelect = jest.fn();
      const onTaskSelect = jest.fn();
      const { unmount } = render(
        <NotesListPanel
          {...defaultProps}
          selectedFolderId="folder-1"
          onNoteSelect={onNoteSelect}
          onTaskSelect={onTaskSelect}
        />,
        { wrapper: TestWrapper }
      );

      // Wait for task to load
      await waitFor(() => {
        expect(screen.getByText('Test Task')).toBeInTheDocument();
      });

      // Click the task card
      const taskCard = screen.getByTestId(`task-card-${mockTaskId}`);
      taskCard.click();

      await waitFor(() => {
        // Note selection should be cleared
        expect(onNoteSelect).toHaveBeenCalledWith(null);
        // Task should be selected
        expect(onTaskSelect).toHaveBeenCalledWith(mockTaskId);
      });

      unmount();
    });

    it('should show task count in header', async () => {
      jest.useRealTimers();

      const mockNotes = [
        {
          id: 'note1',
          title: 'Test Note',
          sdId: 'default',
          folderId: 'folder-1',
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Preview',
          contentText: 'Content',
        },
      ];

      mockElectronAPI.note.list.mockResolvedValue(mockNotes);
      mockElectronAPI.task.list.mockResolvedValue([mockTask]);

      const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
        wrapper: TestWrapper,
      });

      // Wait for content to load - should show total count
      await waitFor(() => {
        expect(screen.getByText('Items (2)')).toBeInTheDocument();
      });

      // Toggle buttons should show individual counts
      expect(screen.getByText(/Notes \(1\)/)).toBeInTheDocument();
      expect(screen.getByText(/Tasks \(1\)/)).toBeInTheDocument();

      unmount();
    });

    it('should show divider between notes and tasks', async () => {
      jest.useRealTimers();

      const mockNotes = [
        {
          id: 'note1',
          title: 'Test Note',
          sdId: 'default',
          folderId: 'folder-1',
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Preview',
          contentText: 'Content',
        },
      ];

      mockElectronAPI.note.list.mockResolvedValue(mockNotes);
      mockElectronAPI.task.list.mockResolvedValue([mockTask]);

      const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
        wrapper: TestWrapper,
      });

      // Wait for content to load
      await waitFor(() => {
        expect(screen.getByText('Test Note')).toBeInTheDocument();
        expect(screen.getByText('Test Task')).toBeInTheDocument();
      });

      // Should show "Tasks" divider
      expect(screen.getByText('Tasks')).toBeInTheDocument();

      unmount();
    });
  });

  describe('Date Filter', () => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;

    // Base task template for date filter tests
    const baseTask = {
      id: '12345678-1234-1234-1234-123456789abc',
      title: 'Test Task',
      sdId: 'default',
      folderId: 'folder-1',
      created: now,
      modified: now,
      deleted: false,
      pinned: false,
      projectId: 'project-1',
      stateId: 'state-1',
      priority: 3 as const,
      typeId: 'type-1',
      color: 'red' as const,
      parentTaskId: null,
      contentPreview: 'Task description preview',
      stateName: 'In Progress',
      stateColor: '#0000ff',
      isTerminal: false,
      typeName: 'Bug',
      childCount: 0,
      hasUncompletedBlockers: false,
      projectSlugPrefix: 'TEST',
    };

    it('should render date filter dropdown', async () => {
      jest.useRealTimers();
      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.task.list.mockResolvedValue([]);

      const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
        wrapper: TestWrapper,
      });

      // Wait for render - find by the select element's id
      await waitFor(() => {
        expect(screen.getByLabelText('Modified')).toBeInTheDocument();
      });

      // Default should be "Any time"
      expect(screen.getByText('Any time')).toBeInTheDocument();

      unmount();
    });

    it('should filter notes by modified date', async () => {
      jest.useRealTimers();

      const recentNote = {
        id: 'recent-note',
        title: 'Recent Note',
        sdId: 'default',
        folderId: 'folder-1',
        created: now,
        modified: now - 2 * day, // 2 days ago
        deleted: false,
        pinned: false,
        contentPreview: 'Preview',
        contentText: 'Content',
      };

      const oldNote = {
        id: 'old-note',
        title: 'Old Note',
        sdId: 'default',
        folderId: 'folder-1',
        created: now - 60 * day,
        modified: now - 60 * day, // 60 days ago
        deleted: false,
        pinned: false,
        contentPreview: 'Preview',
        contentText: 'Content',
      };

      mockElectronAPI.note.list.mockResolvedValue([recentNote, oldNote]);
      mockElectronAPI.task.list.mockResolvedValue([]);

      const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
        wrapper: TestWrapper,
      });

      // Wait for both notes to appear
      await waitFor(() => {
        expect(screen.getByText('Recent Note')).toBeInTheDocument();
        expect(screen.getByText('Old Note')).toBeInTheDocument();
      });

      // Open dropdown and select "Last 7 days" - use the select id
      const dropdown = screen.getByLabelText('Modified');
      fireEvent.mouseDown(dropdown);

      const weekOption = await screen.findByRole('option', { name: 'Last 7 days' });
      fireEvent.click(weekOption);

      // Only recent note should be visible
      await waitFor(() => {
        expect(screen.getByText('Recent Note')).toBeInTheDocument();
        expect(screen.queryByText('Old Note')).not.toBeInTheDocument();
      });

      // Header count should update
      expect(screen.getByText('Notes (1)')).toBeInTheDocument();

      unmount();
    });

    it('should filter tasks by modified date', async () => {
      jest.useRealTimers();

      const recentTask = {
        ...baseTask,
        id: '12345678-1234-1234-1234-123456789abc',
        title: 'Recent Task',
        modified: now - 2 * day, // 2 days ago
      };

      const oldTask = {
        ...baseTask,
        id: '12345678-1234-1234-1234-123456789def',
        title: 'Old Task',
        modified: now - 60 * day, // 60 days ago
      };

      mockElectronAPI.note.list.mockResolvedValue([]);
      mockElectronAPI.task.list.mockResolvedValue([recentTask, oldTask]);

      const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
        wrapper: TestWrapper,
      });

      // Wait for both tasks to appear
      await waitFor(() => {
        expect(screen.getByText('Recent Task')).toBeInTheDocument();
        expect(screen.getByText('Old Task')).toBeInTheDocument();
      });

      // Open dropdown and select "Last 30 days"
      const dropdown = screen.getByLabelText('Modified');
      fireEvent.mouseDown(dropdown);

      const monthOption = await screen.findByRole('option', { name: 'Last 30 days' });
      fireEvent.click(monthOption);

      // Only recent task should be visible
      await waitFor(() => {
        expect(screen.getByText('Recent Task')).toBeInTheDocument();
        expect(screen.queryByText('Old Task')).not.toBeInTheDocument();
      });

      unmount();
    });

    it('should show empty message when no items match date filter', async () => {
      jest.useRealTimers();

      const oldNote = {
        id: 'old-note',
        title: 'Old Note',
        sdId: 'default',
        folderId: 'folder-1',
        created: now - 60 * day,
        modified: now - 60 * day, // 60 days ago
        deleted: false,
        pinned: false,
        contentPreview: 'Preview',
        contentText: 'Content',
      };

      mockElectronAPI.note.list.mockResolvedValue([oldNote]);
      mockElectronAPI.task.list.mockResolvedValue([]);

      const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
        wrapper: TestWrapper,
      });

      // Wait for both note and date filter dropdown to appear (indicates loading complete)
      await waitFor(() => {
        expect(screen.getByText('Old Note')).toBeInTheDocument();
        expect(screen.getByLabelText('Modified')).toBeInTheDocument();
      });

      // Wait a tick for all async operations to settle
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Open dropdown and select "Today"
      const dropdown = screen.getByLabelText('Modified');
      fireEvent.mouseDown(dropdown);

      const todayOption = await screen.findByRole('option', { name: 'Today' });
      fireEvent.click(todayOption);

      // Should show empty message specific to date filter (uses 'items' since viewFilter defaults to 'all')
      await waitFor(
        () => {
          expect(screen.getByText('No items match the date filter')).toBeInTheDocument();
        },
        { timeout: 3000 }
      );

      unmount();
    });

    it('should show date filter dropdown for special folders', async () => {
      jest.useRealTimers();
      mockElectronAPI.note.list.mockResolvedValue([]);

      const { unmount } = render(
        <NotesListPanel {...defaultProps} selectedFolderId="all-notes" />,
        { wrapper: TestWrapper }
      );

      // Date filter should still be visible for special folders
      await waitFor(() => {
        expect(screen.getByLabelText('Modified')).toBeInTheDocument();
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
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('matching', 50);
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
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('matching', 50);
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
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('matching', 50);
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
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('matching', 50);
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

      // Wait for any debounced operations from previous tests to complete
      // The component uses 500ms debounce for search re-runs
      await new Promise((resolve) => setTimeout(resolve, 600));

      // Clear mocks before starting this test to ensure clean slate
      mockElectronAPI.note.list.mockClear();
      mockElectronAPI.note.searchUnified.mockClear();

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

      // Clear mocks again before firing event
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
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('matching', 50);
      });

      // note.list should NOT have been called
      expect(mockElectronAPI.note.list).not.toHaveBeenCalled();

      unmount();
    });
  });
});
