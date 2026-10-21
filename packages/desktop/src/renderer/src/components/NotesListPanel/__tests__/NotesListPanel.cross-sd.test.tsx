/**
 * Integration test for cross-SD folder path display in NotesListPanel
 *
 * This test demonstrates the bug: when searching returns notes from storage domains
 * other than the active one, folder IDs are shown instead of folder paths.
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotesListPanel } from '../NotesListPanel';
import type { UnifiedSearchResult } from '@notecove/shared';
import { StorageDirectoryProvider } from '../../../contexts/StorageDirectoryContext';

// Mock i18n
jest.mock('../../../i18n', () => ({}));

// No-op function for mock return values
const noop = () => {};

// Mock window.electronAPI
const mockElectronAPI = {
  sd: {
    list: jest.fn(),
    getActive: jest.fn(),
    onUpdated: jest.fn().mockReturnValue(noop),
  },
  folder: {
    list: jest.fn(),
    listAll: jest.fn(),
    onSelected: jest.fn().mockReturnValue(noop),
    onUpdated: jest.fn().mockReturnValue(noop),
  },
  note: {
    list: jest.fn(),
    searchUnified: jest.fn(),
    getCountForFolder: jest.fn(),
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
  task: {
    list: jest.fn(),
    listForFolder: jest.fn(),
    listAll: jest.fn(),
    togglePin: jest.fn().mockResolvedValue(undefined),
    onCreated: jest.fn().mockReturnValue(noop),
    onUpdated: jest.fn().mockReturnValue(noop),
    onStateChanged: jest.fn().mockReturnValue(noop),
    onPriorityChanged: jest.fn().mockReturnValue(noop),
    onMovedToProject: jest.fn().mockReturnValue(noop),
    onSynced: jest.fn().mockReturnValue(noop),
    onDeleted: jest.fn().mockReturnValue(noop),
    onPermanentDeleted: jest.fn().mockReturnValue(noop),
    onMoved: jest.fn().mockReturnValue(noop),
    onPinned: jest.fn().mockReturnValue(noop),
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

// Setup global mocks
Object.defineProperty(window, 'electronAPI', {
  value: mockElectronAPI,
  writable: true,
});

describe('NotesListPanel - Cross-SD Folder Path Display', () => {
  const mockActiveSdId = 'sd-main';
  const mockOtherSdId = 'sd-work';

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock active SD
    mockElectronAPI.sd.getActive.mockResolvedValue({
      id: mockActiveSdId,
      name: 'Personal',
      path: '/path/to/personal',
    });

    // Mock SD list with multiple SDs
    mockElectronAPI.sd.list.mockResolvedValue([
      { id: mockActiveSdId, name: 'Personal', path: '/path/to/personal' },
      { id: mockOtherSdId, name: 'Work Projects', path: '/path/to/work' },
    ]);

    // Mock folders from active SD only (current behavior)
    mockElectronAPI.folder.list.mockResolvedValue([
      {
        id: 'folder-1',
        name: 'Personal Notes',
        parentId: null,
        sdId: mockActiveSdId,
        order: 0,
        deleted: false,
      },
    ]);

    // Mock folders from all SDs (what we'll use in the fix)
    mockElectronAPI.folder.listAll.mockResolvedValue([
      {
        sdId: mockActiveSdId,
        sdName: 'Personal',
        folders: [
          {
            id: 'folder-1',
            name: 'Personal Notes',
            parentId: null,
            sdId: mockActiveSdId,
            order: 0,
            deleted: false,
          },
        ],
      },
      {
        sdId: mockOtherSdId,
        sdName: 'Work Projects',
        folders: [
          {
            id: 'folder-2',
            name: 'Client Work',
            parentId: null,
            sdId: mockOtherSdId,
            order: 0,
            deleted: false,
          },
          {
            id: 'folder-3',
            name: 'Acme Corp',
            parentId: 'folder-2',
            sdId: mockOtherSdId,
            order: 0,
            deleted: false,
          },
        ],
      },
    ]);

    // Mock note list (empty by default, search is used instead)
    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.note.getCountForFolder.mockResolvedValue(0);

    // Mock task list (empty)
    mockElectronAPI.task.list.mockResolvedValue([]);
    mockElectronAPI.task.listForFolder.mockResolvedValue([]);
  });

  it('should display folder path with SD name for cross-SD search results', async () => {
    // Mock search results that include notes from different SDs
    const mockSearchResults: UnifiedSearchResult[] = [
      {
        type: 'note',
        noteId: 'note-1',
        title: 'My Personal Note',
        snippet: 'This is a personal note...',
        rank: 1.5,
        folderId: 'folder-1',
        created: Date.now(),
        modified: Date.now(),
        sdId: mockActiveSdId, // Note from active SD
      },
      {
        type: 'note',
        noteId: 'note-2',
        title: 'Work Project Plan',
        snippet: 'Project plan for Acme Corp...',
        rank: 1.2,
        folderId: 'folder-3', // Nested folder in different SD
        created: Date.now(),
        modified: Date.now(),
        sdId: mockOtherSdId, // Note from DIFFERENT SD
      },
    ];

    mockElectronAPI.note.searchUnified.mockResolvedValue(mockSearchResults);

    // Render component wrapped in StorageDirectoryProvider
    render(
      <StorageDirectoryProvider>
        <NotesListPanel
          activeSdId={mockActiveSdId}
          activeSdName="Personal"
          selectedFolderId={null}
          selectedNoteId={null}
          onNoteSelect={jest.fn()}
          onNoteCreated={jest.fn()}
        />
      </StorageDirectoryProvider>
    );

    // Find and interact with search input
    const searchInput = screen.getByPlaceholderText(/search/i);

    // Type search query
    fireEvent.change(searchInput, { target: { value: 'project' } });

    // Wait for debounced search to trigger
    await waitFor(
      () => {
        expect(mockElectronAPI.note.searchUnified).toHaveBeenCalledWith('project', 50, undefined);
      },
      { timeout: 1000 }
    );

    // Wait for notes to be rendered
    await waitFor(() => {
      expect(screen.getByText('My Personal Note')).toBeInTheDocument();
      expect(screen.getByText('Work Project Plan')).toBeInTheDocument();
    });

    // CRITICAL ASSERTION: Verify folder paths display correctly

    // For note from active SD, should show: "Personal / Personal Notes"
    // (or just "Personal Notes" depending on implementation)
    expect(screen.getByText(/Personal Notes/)).toBeInTheDocument();

    // For note from different SD, should show: "Work Projects / Client Work / Acme Corp"
    // NOT the folder ID "folder-3" or SD ID "sd-work"
    const folderPathElement = screen.getByText(/Work Projects.*Client Work.*Acme Corp/);
    expect(folderPathElement).toBeInTheDocument();

    // NEGATIVE ASSERTION: Should NOT show folder IDs
    expect(screen.queryByText('folder-3')).not.toBeInTheDocument();
    expect(screen.queryByText('sd-work')).not.toBeInTheDocument();

    // Should NOT show SD ID instead of SD name
    expect(screen.queryByText(mockOtherSdId)).not.toBeInTheDocument();
  });

  it('should handle notes with no folder (root level) in different SDs', async () => {
    const mockSearchResults: UnifiedSearchResult[] = [
      {
        type: 'note',
        noteId: 'note-root',
        title: 'Root Level Note',
        snippet: 'A note at root level...',
        rank: 1.0,
        folderId: null, // No folder
        created: Date.now(),
        modified: Date.now(),
        sdId: mockOtherSdId, // Different SD, no folder
      },
    ];

    mockElectronAPI.note.searchUnified.mockResolvedValue(mockSearchResults);

    render(
      <StorageDirectoryProvider>
        <NotesListPanel
          activeSdId={mockActiveSdId}
          activeSdName="Personal"
          selectedFolderId={null}
          selectedNoteId={null}
          onNoteSelect={jest.fn()}
          onNoteCreated={jest.fn()}
        />
      </StorageDirectoryProvider>
    );

    const searchInput = screen.getByPlaceholderText(/search/i);
    fireEvent.change(searchInput, { target: { value: 'root' } });

    await waitFor(
      () => {
        expect(screen.getByText('Root Level Note')).toBeInTheDocument();
      },
      { timeout: 1000 }
    );

    // Should show just the SD name "Work Projects" for root-level notes
    expect(screen.getByText(/Work Projects/)).toBeInTheDocument();

    // Should NOT show SD ID
    expect(screen.queryByText(mockOtherSdId)).not.toBeInTheDocument();
  });
});
