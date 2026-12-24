/**
 * NotesListPanel Test Utilities
 *
 * Shared mocks, fixtures, and setup for NotesListPanel tests.
 */

import React from 'react';
import { StorageDirectoryProvider } from '../../../contexts/StorageDirectoryContext';

// Mock i18n - must be called before importing components that use it
jest.mock('../../../i18n', () => ({}));

// No-op function for mock return values
export const noop = () => {};

// ============================================================================
// Callback Stores
// ============================================================================

// Store for folder.onSelected callbacks so tests can trigger them
export let folderSelectedCallbacks: ((folderId: string) => void)[] = [];

// Store for note event callbacks so tests can trigger them
export let noteCreatedCallbacks: ((data: {
  sdId: string;
  noteId: string;
  folderId: string | null;
}) => void)[] = [];
export let noteDeletedCallbacks: ((noteId: string) => void)[] = [];
export let noteRestoredCallbacks: ((noteId: string) => void)[] = [];
export let noteExternalUpdateCallbacks: ((data: {
  operation: string;
  noteIds: string[];
}) => void)[] = [];
export let noteTitleUpdatedCallbacks: ((data: {
  noteId: string;
  title: string;
  modified: number;
  contentPreview?: string;
}) => void)[] = [];

// Store for sd.onUpdated callbacks so tests can trigger them
export let sdUpdatedCallbacks: ((data: { operation: string; sdId: string }) => void)[] = [];

// Store for note.onMoved callbacks so tests can trigger them
export let noteMovedCallbacks: ((data: {
  noteId: string;
  oldFolderId: string | null;
  newFolderId: string;
}) => void)[] = [];

// Store for note.onPinned callbacks so tests can trigger them
export let notePinnedCallbacks: ((data: { noteId: string; pinned: boolean }) => void)[] = [];

// Store for task event callbacks so tests can trigger them
export let taskUpdatedCallbacks: ((data: {
  task: { id: string };
  projectId: string;
  updates: Record<string, unknown>;
}) => void)[] = [];
export let taskStateChangedCallbacks: ((data: {
  task: { id: string };
  projectId: string;
  newStateId: string;
}) => void)[] = [];
export let taskDeletedCallbacks: ((data: {
  taskId: string;
  projectId: string;
  folderId: string | null;
}) => void)[] = [];

// ============================================================================
// Reset Callbacks
// ============================================================================

export function resetCallbacks(): void {
  folderSelectedCallbacks = [];
  sdUpdatedCallbacks = [];
  noteMovedCallbacks = [];
  noteCreatedCallbacks = [];
  noteDeletedCallbacks = [];
  noteRestoredCallbacks = [];
  noteExternalUpdateCallbacks = [];
  noteTitleUpdatedCallbacks = [];
  notePinnedCallbacks = [];
  taskUpdatedCallbacks = [];
  taskStateChangedCallbacks = [];
  taskDeletedCallbacks = [];
}

// ============================================================================
// Mock ElectronAPI
// ============================================================================

export const mockElectronAPI = {
  sd: {
    list: jest.fn().mockResolvedValue([{ id: 'default', name: 'Personal', path: '/path/to/sd' }]),
    onUpdated: jest.fn().mockReturnValue(noop),
  },
  note: {
    list: jest.fn().mockResolvedValue([]),
    create: jest.fn().mockResolvedValue('new-note-id'),
    search: jest.fn().mockResolvedValue([]),
    searchUnified: jest.fn().mockResolvedValue([]),
    getRecentlyModified: jest.fn().mockResolvedValue([]),
    restore: jest.fn().mockResolvedValue(undefined),
    permanentDelete: jest.fn().mockResolvedValue(undefined),
    duplicate: jest.fn().mockResolvedValue('new-note-id'),
    togglePin: jest.fn().mockResolvedValue(undefined),
    updateListPosition: jest.fn().mockResolvedValue(undefined),
    updateFolderListPosition: jest.fn().mockResolvedValue(undefined),
    onCreated: jest.fn().mockReturnValue(noop),
    onUpdated: jest.fn().mockReturnValue(noop),
    onMetadataUpdated: jest.fn().mockReturnValue(noop),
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
    onUpdated: jest.fn().mockReturnValue(noop),
  },
  tag: {
    getAll: jest.fn().mockResolvedValue([]),
    getNotesWithTags: jest.fn().mockResolvedValue([]),
    getForNotes: jest.fn().mockResolvedValue({}),
    onUpdated: jest.fn().mockReturnValue(noop),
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
    update: jest.fn().mockResolvedValue({}),
    togglePin: jest.fn().mockResolvedValue(undefined),
    onCreated: jest.fn().mockReturnValue(noop),
    onUpdated: jest.fn().mockReturnValue(noop),
    onStateChanged: jest.fn().mockReturnValue(noop),
    onPriorityChanged: jest.fn().mockReturnValue(noop),
    onMoved: jest.fn().mockReturnValue(noop),
    onMovedToProject: jest.fn().mockReturnValue(noop),
    onSynced: jest.fn().mockReturnValue(noop),
    onDeleted: jest.fn().mockReturnValue(noop),
    onPermanentDeleted: jest.fn().mockReturnValue(noop),
    onPinned: jest.fn().mockReturnValue(noop),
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
    onTypeAdded: jest.fn().mockReturnValue(noop),
    onTypeUpdated: jest.fn().mockReturnValue(noop),
    onTypeRemoved: jest.fn().mockReturnValue(noop),
    onTypesReordered: jest.fn().mockReturnValue(noop),
  },
};

// Set up window.electronAPI
Object.defineProperty(window, 'electronAPI', {
  value: mockElectronAPI,
  writable: true,
});

// ============================================================================
// Default Props
// ============================================================================

export const defaultProps = {
  selectedNoteId: null as string | null,
  onNoteSelect: jest.fn(),
  activeSdId: 'default',
  selectedFolderId: null as string | null,
};

// ============================================================================
// Test Wrapper
// ============================================================================

export function TestWrapper({ children }: { children: React.ReactNode }) {
  return <StorageDirectoryProvider>{children}</StorageDirectoryProvider>;
}

// ============================================================================
// Setup Helpers
// ============================================================================

/**
 * Reset all mocks and callbacks to default state.
 * Call this in beforeEach.
 */
export function setupMocks(): void {
  jest.clearAllMocks();
  resetCallbacks();
  defaultProps.onNoteSelect.mockClear();

  // Ensure window.electronAPI is set to our mock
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
  mockElectronAPI.note.updateListPosition.mockResolvedValue(undefined);
  mockElectronAPI.note.updateFolderListPosition.mockResolvedValue(undefined);
  mockElectronAPI.note.onCreated.mockReturnValue(noop);
  mockElectronAPI.note.onUpdated.mockReturnValue(noop);
  mockElectronAPI.note.onMetadataUpdated.mockReturnValue(noop);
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
  mockElectronAPI.tag.getForNotes.mockResolvedValue({});
  mockElectronAPI.appState.set.mockResolvedValue(undefined);
  mockElectronAPI.task.list.mockResolvedValue([]);
  mockElectronAPI.task.update.mockResolvedValue({});
  mockElectronAPI.task.onCreated.mockReturnValue(noop);
  mockElectronAPI.task.onSynced.mockReturnValue(noop);

  // Set up task.onUpdated to capture callbacks
  mockElectronAPI.task.onUpdated.mockImplementation(
    (
      callback: (data: {
        task: { id: string };
        projectId: string;
        updates: Record<string, unknown>;
      }) => void
    ) => {
      taskUpdatedCallbacks.push(callback);
      return () => {
        taskUpdatedCallbacks = taskUpdatedCallbacks.filter((cb) => cb !== callback);
      };
    }
  );

  // Set up task.onStateChanged to capture callbacks
  mockElectronAPI.task.onStateChanged.mockImplementation(
    (callback: (data: { task: { id: string }; projectId: string; newStateId: string }) => void) => {
      taskStateChangedCallbacks.push(callback);
      return () => {
        taskStateChangedCallbacks = taskStateChangedCallbacks.filter((cb) => cb !== callback);
      };
    }
  );

  // Set up task.onDeleted to capture callbacks
  mockElectronAPI.task.onDeleted.mockImplementation(
    (callback: (data: { taskId: string; projectId: string; folderId: string | null }) => void) => {
      taskDeletedCallbacks.push(callback);
      return () => {
        taskDeletedCallbacks = taskDeletedCallbacks.filter((cb) => cb !== callback);
      };
    }
  );
  mockElectronAPI.project.list.mockResolvedValue([]);
  mockElectronAPI.project.getStates.mockResolvedValue([]);
  mockElectronAPI.project.onCreated.mockReturnValue(noop);
  mockElectronAPI.project.onUpdated.mockReturnValue(noop);
  mockElectronAPI.project.onDeleted.mockReturnValue(noop);
  mockElectronAPI.project.onStateAdded.mockReturnValue(noop);
  mockElectronAPI.project.onStateUpdated.mockReturnValue(noop);
  mockElectronAPI.project.onStateRemoved.mockReturnValue(noop);
  mockElectronAPI.project.onStatesReordered.mockReturnValue(noop);
  mockElectronAPI.project.onTypeAdded.mockReturnValue(noop);
  mockElectronAPI.project.onTypeUpdated.mockReturnValue(noop);
  mockElectronAPI.project.onTypeRemoved.mockReturnValue(noop);
  mockElectronAPI.project.onTypesReordered.mockReturnValue(noop);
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
      callback: (data: { noteId: string; oldFolderId: string | null; newFolderId: string }) => void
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

  // Set up note.onPinned to capture callbacks
  mockElectronAPI.note.onPinned.mockImplementation(
    (callback: (data: { noteId: string; pinned: boolean }) => void) => {
      notePinnedCallbacks.push(callback);
      return () => {
        notePinnedCallbacks = notePinnedCallbacks.filter((cb) => cb !== callback);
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
}

// ============================================================================
// Test Note Fixtures
// ============================================================================

export function createTestNote(overrides: Partial<TestNote> = {}): TestNote {
  return {
    id: 'note-1',
    title: 'Test Note',
    sdId: 'default',
    folderId: null,
    created: Date.now(),
    modified: Date.now(),
    deleted: false,
    pinned: false,
    contentPreview: 'Test content preview',
    contentText: 'Test content text',
    ...overrides,
  };
}

export interface TestNote {
  id: string;
  title: string;
  sdId: string;
  folderId: string | null;
  created: number;
  modified: number;
  deleted: boolean;
  pinned: boolean;
  contentPreview: string;
  contentText: string;
  listPosition?: string | null;
  folderListPosition?: string | null;
}

export function createTestTask(overrides: Partial<TestTask> = {}): TestTask {
  return {
    id: 'task-1',
    title: 'Test Task',
    sdId: 'default',
    folderId: null,
    projectId: null,
    stateId: null,
    priority: 0,
    created: Date.now(),
    modified: Date.now(),
    deleted: false,
    completed: false,
    ...overrides,
  };
}

export interface TestTask {
  id: string;
  title: string;
  sdId: string;
  folderId: string | null;
  projectId: string | null;
  stateId: string | null;
  priority: number;
  created: number;
  modified: number;
  deleted: boolean;
  completed: boolean;
}
