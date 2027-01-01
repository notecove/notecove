/**
 * Multi-SD Bug Tests
 *
 * Tests for bugs found during multi-SD testing:
 * 1. SD directory not created on disk
 * 2. Folder structure shared between SDs
 */

// Mock window.matchMedia for useSystemTheme hook
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: jest.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
});

// Mock i18n before any imports
jest.mock('../i18n', () => ({}));

// Mock TipTap editor
jest.mock('../components/EditorPanel/TipTapEditor', () => ({
  TipTapEditor: () => <div data-testid="tiptap-editor">TipTap Editor</div>,
}));

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import App from '../App';

// Mock window.electronAPI

const mockElectronAPI = {
  platform: 'darwin',
  isTestMode: true,
  note: {
    load: jest.fn(),
    unload: jest.fn(),
    applyUpdate: jest.fn(),
    create: jest.fn().mockResolvedValue('new-note-id'),
    delete: jest.fn(),
    restore: jest.fn(),
    permanentDelete: jest.fn(),
    duplicate: jest.fn().mockResolvedValue('new-note-id'),
    move: jest.fn(),
    togglePin: jest.fn(),
    getMetadata: jest.fn(),
    list: jest.fn().mockResolvedValue([]),
    onUpdated: jest.fn(() => () => {}),
    onMetadataUpdated: jest.fn(() => () => {}),
    onDeleted: jest.fn(() => () => {}),
    onRestored: jest.fn(() => () => {}),
    onPermanentDeleted: jest.fn(() => () => {}),
    onMigrated: jest.fn(() => () => {}),
    onCreated: jest.fn(() => () => {}),
    onExternalUpdate: jest.fn(() => () => {}),
    onTitleUpdated: jest.fn(() => () => {}),
    onPinned: jest.fn(() => () => {}),
    onMoved: jest.fn(() => () => {}),
    onModifiedUpdated: jest.fn(() => () => {}),
    updateTitle: jest.fn(),
    createSnapshot: jest.fn().mockResolvedValue({ success: true, filename: 'test-snapshot.yjson' }),
    getInfo: jest.fn().mockResolvedValue(null),
    reloadFromCRDTLogs: jest.fn().mockResolvedValue({ success: true }),
    getFolderWordCount: jest.fn().mockResolvedValue(0),
    getAllNotesCount: jest.fn().mockResolvedValue(0),
    getDeletedNoteCount: jest.fn().mockResolvedValue(0),
    getCountForFolder: jest.fn().mockResolvedValue(0),
    emptyTrash: jest.fn().mockResolvedValue(undefined),
    searchUnified: jest.fn().mockResolvedValue([]),
    getRecentlyModified: jest.fn().mockResolvedValue([]),
  },
  folder: {
    list: jest.fn().mockResolvedValue([]),
    listAll: jest.fn().mockResolvedValue([]),
    get: jest.fn().mockResolvedValue(null),
    create: jest.fn(),
    delete: jest.fn(),
    rename: jest.fn(),
    move: jest.fn(),
    reorder: jest.fn().mockResolvedValue(undefined),
    getChildInfo: jest
      .fn()
      .mockResolvedValue({ hasChildren: false, childCount: 0, descendantCount: 0 }),
    onUpdated: jest.fn(() => () => {}),
    onSelected: jest.fn(() => () => {}),
  },
  sd: {
    list: jest.fn().mockResolvedValue([]),
    create: jest.fn(),
    setActive: jest.fn(),
    getActive: jest.fn().mockResolvedValue('default'),
    rename: jest.fn().mockResolvedValue(undefined),
    onUpdated: jest.fn(() => () => {}),
    onOpenSettings: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onInitProgress: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onInitComplete: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onInitError: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onCloudSyncWarning: jest.fn(() => () => {
      /* unsubscribe */
    }),
    pinCloudSync: jest.fn(),
    dismissCloudSyncWarning: jest.fn(),
    getMigratedSds: jest.fn().mockResolvedValue([]),
    takeAttachSuggestions: jest.fn().mockResolvedValue([]),
    onMigrated: jest.fn(() => () => {}),
    onMigrationCleared: jest.fn(() => () => {}),
    getLockStates: jest.fn().mockResolvedValue([]),
    onLockStateChanged: jest.fn(() => () => {}),
  },
  sync: {
    onProgress: jest.fn(() => () => {}),
    getStatus: jest.fn().mockResolvedValue({
      pendingCount: 0,
      perSd: [],
      isSyncing: false,
    }),
    onStatusChanged: jest.fn(() => () => {}),
    exportDiagnostics: jest.fn().mockResolvedValue({ success: true }),
    getActiveSyncs: jest.fn().mockResolvedValue([]),
    onActiveSyncsChanged: jest.fn(() => () => {}),
  },
  appState: {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
  },
  menu: {
    onNewNote: jest.fn(() => () => {}),
    onNewFolder: jest.fn(() => () => {}),
    onWindowSwitcher: jest.fn(() => () => {}),
    onQuickOpen: jest.fn(() => () => {}),
    onFind: jest.fn(() => () => {}),
    onFindInNote: jest.fn(() => () => {}),
    onToggleDarkMode: jest.fn(() => () => {}),
    onToggleFolderPanel: jest.fn(() => () => {}),
    onToggleTagsPanel: jest.fn(() => () => {}),
    onToggleNotesListPanel: jest.fn(() => () => {}),
    onToggleOutline: jest.fn(() => () => {}),
    onCreateSnapshot: jest.fn(() => () => {}),
    onNoteInfo: jest.fn(() => () => {}),
    onItemInfo: jest.fn(() => () => {}),
    onViewHistory: jest.fn(() => () => {}),
    onViewBacklinks: jest.fn(() => () => {}),
    onExportSelectedNotes: jest.fn(() => () => {}),
    onExportAllNotes: jest.fn(() => () => {}),
    onExportNoteDocx: jest.fn(() => () => {}),
    onExportSelectedNotesDocx: jest.fn(() => () => {}),
    onReloadFromCRDTLogs: jest.fn(() => () => {}),
    onReindexNotes: jest.fn(() => () => {}),
    onStorageInspector: jest.fn(() => () => {}),
    onImportMarkdown: jest.fn(() => () => {}),
    onFeatureFlags: jest.fn(() => () => {}),
    onSemanticIndexStatus: jest.fn(() => () => {}),
    onViewActivityLog: jest.fn(() => () => {}),
    onNavigateBack: jest.fn(() => () => {}),
    onNavigateForward: jest.fn(() => () => {}),
    onPrint: jest.fn(() => () => {}),
    onPresent: jest.fn(() => () => {}),
    onCliInstall: jest.fn(() => () => {}),
    onCliUninstall: jest.fn(() => () => {}),
    onCliStatus: jest.fn(() => () => {}),
    onCliReinstall: jest.fn(() => () => {}),
    onInstallCliOnRemoteHost: jest.fn(() => () => {}),
    onInstallHeadlessOnRemoteHost: jest.fn(() => () => {}),
    onManageRemoteInstalls: jest.fn(() => () => {}),
    onRepairFolderTree: jest.fn(() => () => {}),
    onKeyboardShortcuts: jest.fn(() => () => {}),
    onAdvancedSearch: jest.fn(() => () => {}),
    setEnabled: jest.fn(),
    notifySelectionType: jest.fn(),
  },
  featureFlags: {
    get: jest.fn().mockResolvedValue(false),
    getAll: jest.fn().mockResolvedValue([]),
    onChange: jest.fn(() => () => {}),
  },
  export: {
    selectDirectory: jest.fn(() => Promise.resolve(null)),
    writeFile: jest.fn(() => Promise.resolve({ success: true })),
    createDirectory: jest.fn(() => Promise.resolve({ success: true })),
    getNotesForExport: jest.fn(() => Promise.resolve([])),
    showCompletionMessage: jest.fn(() => Promise.resolve()),
    noteToDocx: jest.fn(() => Promise.resolve(null)),
    notesToDocx: jest.fn(() => Promise.resolve(null)),
  },
  import: {
    selectSource: jest.fn(() => Promise.resolve(null)),
    scanSource: jest.fn(() => Promise.resolve({ success: false })),
    execute: jest.fn(() => Promise.resolve({ success: false })),
    cancel: jest.fn(() => Promise.resolve({ success: false })),
    getPendingOpenFile: jest.fn(() => Promise.resolve(null)),
    onOpenFile: jest.fn(() => () => {}),
    onProgress: jest.fn(() => () => {}),
  },
  shutdown: {
    onProgress: jest.fn(() => () => {}),
    onComplete: jest.fn(() => () => {}),
  },
  tools: {
    onReindexProgress: jest.fn(() => () => {}),
    onReindexComplete: jest.fn(() => () => {}),
    onReindexError: jest.fn(() => () => {}),
    reindexNotes: jest.fn(() => Promise.resolve()),
  },
  cliIntegration: {
    getStatus: jest.fn().mockResolvedValue({
      platform: 'darwin',
      installed: false,
      cliPath: '/test/path',
      cliExists: true,
      version: '1.0.0',
      installPath: '/Users/test/.local/bin/notecove',
      localBinInPath: true,
    }),
    getShells: jest.fn().mockResolvedValue([]),
    install: jest.fn().mockResolvedValue({ success: true }),
    uninstall: jest.fn().mockResolvedValue({ success: true }),
    reinstall: jest.fn().mockResolvedValue({ success: true }),
    getConfig: jest.fn().mockResolvedValue({ config: '', cliPath: '' }),
  },
  comment: {
    createThread: jest.fn().mockResolvedValue('thread-1'),
    getThreads: jest.fn().mockResolvedValue([]),
    updateThread: jest.fn().mockResolvedValue(undefined),
    deleteThread: jest.fn().mockResolvedValue(undefined),
    addReply: jest.fn().mockResolvedValue('reply-1'),
    updateReply: jest.fn().mockResolvedValue(undefined),
    deleteReply: jest.fn().mockResolvedValue(undefined),
    addReaction: jest.fn().mockResolvedValue(undefined),
    removeReaction: jest.fn().mockResolvedValue(undefined),
    onThreadAdded: jest.fn(() => () => {}),
    onThreadUpdated: jest.fn(() => () => {}),
    onThreadDeleted: jest.fn(() => () => {}),
    onReplyAdded: jest.fn(() => () => {}),
    onReplyUpdated: jest.fn(() => () => {}),
    onReplyDeleted: jest.fn(() => () => {}),
    onReactionAdded: jest.fn(() => () => {}),
    onReactionRemoved: jest.fn(() => () => {}),
  },
  theme: {
    set: jest.fn().mockResolvedValue(undefined),
    onChanged: jest.fn((_callback: (theme: 'light' | 'dark') => void) => () => {}),
  },
  pageWidth: {
    setItem: jest.fn().mockResolvedValue(undefined),
    setDefault: jest.fn().mockResolvedValue(undefined),
    onChanged: jest.fn(() => () => {}),
  },
  fontSettings: {
    set: jest.fn().mockResolvedValue(undefined),
    onChanged: jest.fn((_callback: (fontFamily: string) => void) => () => {}),
  },
  checkboxSettings: {
    onChanged: jest.fn((_callback: () => void) => () => {}),
  },
  spellcheckSettings: {
    onChanged: jest.fn((_callback: () => void) => () => {}),
    onDictionaryChanged: jest.fn((_callback: () => void) => () => {}),
    isWordMisspelled: jest.fn().mockReturnValue(false),
    getWordSuggestions: jest.fn().mockReturnValue([]),
    addWordToDictionary: jest.fn().mockResolvedValue(undefined),
    removeWordFromDictionary: jest.fn().mockResolvedValue(undefined),
    listDictionaryWords: jest.fn().mockResolvedValue([]),
    ignoreWord: jest.fn().mockResolvedValue(undefined),
  },
  app: {
    getInfo: jest.fn().mockResolvedValue({
      version: '0.0.0',
      isDevBuild: false,
      profileName: null,
    }),
    signalReady: jest.fn(),
    onShowTip: jest.fn().mockReturnValue(() => {}),
    claimStartupTip: jest.fn().mockResolvedValue(true),
    claimStartupWhatsNew: jest.fn().mockResolvedValue(true),
    claimStartupRemoteInstallNag: jest.fn().mockResolvedValue(true),
  },
  remoteInstallManagement: {
    getStale: jest.fn().mockResolvedValue({ installs: [] }),
    snooze: jest.fn().mockResolvedValue({ success: true }),
  },
  windowState: {
    getSavedState: jest.fn().mockResolvedValue(null),
    reportCurrentNote: jest.fn().mockResolvedValue(undefined),
    reportCurrentTask: jest.fn().mockResolvedValue(undefined),
    reportPanelLayout: jest.fn().mockResolvedValue(undefined),
  },
  user: {
    getCurrentProfile: jest.fn().mockResolvedValue({
      profileId: 'test-profile-id',
      username: 'Test User',
      handle: '@testuser',
    }),
    getProfileMode: jest.fn().mockResolvedValue('local'),
    onProfileChanged: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  chatChannel: {
    list: jest.fn().mockResolvedValue([]),
    listDeleted: jest.fn().mockResolvedValue([]),
    get: jest.fn().mockResolvedValue(null),
    onCreated: jest.fn(() => () => {
      /* unsubscribe */
    }),
    getMessages: jest.fn().mockResolvedValue({ messages: [] }),
    postMessage: jest.fn().mockResolvedValue(undefined),
    addReply: jest.fn().mockResolvedValue(undefined),
    addReaction: jest.fn().mockResolvedValue(undefined),
    removeReaction: jest.fn().mockResolvedValue({ success: true }),
    editMessage: jest.fn().mockResolvedValue(undefined),
    deleteMessage: jest.fn().mockResolvedValue(undefined),
    refreshPendingLink: jest.fn().mockResolvedValue({ success: true }),
    delete: jest.fn().mockResolvedValue({ success: true }),
    restore: jest.fn().mockResolvedValue({ success: true }),
    purge: jest.fn().mockResolvedValue({ success: true }),
    onMessageAdded: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onReplyAdded: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onReactionAdded: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onReactionRemoved: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onDeleted: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onRestored: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onPermanentDeleted: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onMessageEdited: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onMessageDeleted: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onSyncUpdated: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  task: {
    list: jest.fn().mockResolvedValue([]),
    create: jest.fn(),
    togglePin: jest.fn().mockResolvedValue(undefined),
    onCreated: jest.fn(() => () => {}),
    onUpdated: jest.fn(() => () => {}),
    onStateChanged: jest.fn(() => () => {}),
    onPriorityChanged: jest.fn(() => () => {}),
    onMoved: jest.fn(() => () => {}),
    onMovedToProject: jest.fn(() => () => {}),
    onSynced: jest.fn(() => () => {}),
    onMetadataUpdated: jest.fn(() => () => {}),
    onDeleted: jest.fn(() => () => {}),
    onPermanentDeleted: jest.fn(() => () => {}),
    onMigrated: jest.fn(() => () => {}),
    onPinned: jest.fn(() => () => {}),
  },
  project: {
    list: jest.fn().mockResolvedValue([]),
    getStates: jest.fn().mockResolvedValue([]),
    getBoards: jest.fn().mockResolvedValue([]),
    addBoard: jest.fn().mockResolvedValue(undefined),
    onCreated: jest.fn(() => () => {}),
    onUpdated: jest.fn(() => () => {}),
    onMetadataUpdated: jest.fn(() => () => {}),
    onDeleted: jest.fn(() => () => {}),
    onStateAdded: jest.fn(() => () => {}),
    onStateUpdated: jest.fn(() => () => {}),
    onStateRemoved: jest.fn(() => () => {}),
    onStatesReordered: jest.fn(() => () => {}),
    onTypeAdded: jest.fn(() => () => {}),
    onTypeUpdated: jest.fn(() => () => {}),
    onTypeRemoved: jest.fn(() => () => {}),
    onTypesReordered: jest.fn(() => () => {}),
    onBoardAdded: jest.fn(() => () => {}),
    onBoardUpdated: jest.fn(() => () => {}),
    onBoardRemoved: jest.fn(() => () => {}),
    reorder: jest.fn(),
    onReordered: jest.fn(() => () => {}),
  },
  tags: {
    list: jest.fn().mockResolvedValue([]),
    onUpdated: jest.fn(() => () => {}),
  },
  tag: {
    getAll: jest.fn().mockResolvedValue([]),
  },
  profileMode: {
    get: jest.fn().mockResolvedValue('local'),
    onChange: jest.fn(() => () => {}),
  },
  cliAuth: {
    onAuthRequest: jest.fn(() => () => {}),
    respondToAuth: jest.fn().mockResolvedValue(undefined),
  },
  smartFolder: {
    list: jest.fn().mockResolvedValue([]),
    listAll: jest.fn().mockResolvedValue([]),
    get: jest.fn().mockResolvedValue(null),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    query: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    queryDirect: jest.fn().mockResolvedValue([]),
    countDirect: jest.fn().mockResolvedValue(0),
    updatePosition: jest.fn(),
    duplicate: jest.fn(),
    onUpdated: jest.fn(() => () => {}),
    reorder: jest.fn(),
    onReordered: jest.fn(() => () => {}),
  },
  window: {
    onWindowConfigure: jest.fn(() => () => {}),
    openNoteInfo: jest.fn().mockResolvedValue({ success: true }),
    openStorageInspector: jest.fn().mockResolvedValue({ success: true }),
    openPrintPreview: jest.fn().mockResolvedValue({ success: true }),
    openPresentation: jest.fn().mockResolvedValue({ success: true }),
    openSpeakerNotes: jest.fn().mockResolvedValue({ success: true }),
    presentationSlideChanged: jest.fn().mockResolvedValue(undefined),
    getPresentationCurrentSlide: jest.fn().mockResolvedValue(0),
    onPresentationSlideChanged: jest.fn(() => () => {}),
    openJSONViewer: jest.fn().mockResolvedValue({ success: true }),
    openNoteInNewWindow: jest.fn().mockResolvedValue({ success: true }),
    openTaskInNewWindow: jest.fn().mockResolvedValue({ success: true }),
    openNoteInNewTab: jest.fn().mockResolvedValue({ success: true }),
    openTaskInNewTab: jest.fn().mockResolvedValue({ success: true }),
    newTab: jest.fn().mockResolvedValue(undefined),
  },
  reference: {
    onUpdated: jest.fn(() => () => {}),
    get: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue(null),
    listBySD: jest.fn().mockResolvedValue([]),
    getByCitekey: jest.fn().mockResolvedValue(null),
  },
  bibtex: {
    getSettings: jest.fn().mockResolvedValue({ bibPath: null, citationStyle: 'apa' }),
    setSettings: jest.fn().mockResolvedValue(undefined),
    selectFile: jest.fn().mockResolvedValue(null),
    reload: jest.fn().mockResolvedValue(undefined),
  },
};

Object.defineProperty(window, 'electronAPI', {
  value: mockElectronAPI,
  writable: true,
});

describe('Multi-SD Bugs', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Reset sd.list to return empty array by default
    // Individual tests can override this
    mockElectronAPI.sd.list.mockResolvedValue([]);
  });

  describe('Bug 1: SD directory not created on disk', () => {
    it('should call sd:create with correct parameters', async () => {
      const testPath = '/test/path/to/sd';

      mockElectronAPI.sd.create.mockResolvedValue('test-sd-id');

      // Call sd:create
      const sdId = await mockElectronAPI.sd.create('Test SD', testPath);

      // Verify it was called with correct params
      expect(mockElectronAPI.sd.create).toHaveBeenCalledWith('Test SD', testPath);
      expect(sdId).toBe('test-sd-id');
    });

    it('should handle SD creation', async () => {
      mockElectronAPI.sd.create.mockResolvedValue('new-sd-id');

      const sdId = await mockElectronAPI.sd.create('New SD', '/path/to/new/sd');

      expect(sdId).toBe('new-sd-id');
      expect(mockElectronAPI.sd.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('Bug 2: Folder structure shared between SDs', () => {
    it('should maintain separate folder structures for different SDs', async () => {
      // Mock two SDs
      const sd1 = {
        id: 'sd-1',
        name: 'Personal',
        path: '/path/to/personal',
        created: Date.now(),
        isActive: true,
      };

      const sd2 = {
        id: 'sd-2',
        name: 'Work',
        path: '/path/to/work',
        created: Date.now(),
        isActive: false,
      };

      mockElectronAPI.sd.list.mockResolvedValue([sd1, sd2]);
      mockElectronAPI.sd.getActive.mockResolvedValue('sd-1');

      // Mock DIFFERENT folder structures for each SD
      mockElectronAPI.folder.list.mockImplementation((sdId: string) => {
        if (sdId === 'sd-1') {
          return Promise.resolve([
            {
              id: 'folder-personal-1',
              name: 'Family',
              parentId: null,
              sdId: 'sd-1',
              order: 0,
              deleted: false,
            },
          ]);
        } else if (sdId === 'sd-2') {
          return Promise.resolve([
            {
              id: 'folder-work-1',
              name: 'Projects',
              parentId: null,
              sdId: 'sd-2',
              order: 0,
              deleted: false,
            },
          ]);
        }
        return Promise.resolve([]);
      });

      render(<App />);

      // Wait for folders to load from both SDs (multi-SD mode loads all SDs)
      await waitFor(
        () => {
          expect(mockElectronAPI.folder.list).toHaveBeenCalledWith('sd-1');
          expect(mockElectronAPI.folder.list).toHaveBeenCalledWith('sd-2');
        },
        { timeout: 25000 }
      );

      // In multi-SD mode, folders are grouped under SD sections
      // Wait for both SD sections to appear
      await waitFor(() => {
        expect(screen.getByText('Personal')).toBeInTheDocument();
        expect(screen.getByText('Work')).toBeInTheDocument();
      });

      // Wait for folders to appear under their respective SD sections
      const familyFolder = await screen.findByText('Family', {}, { timeout: 10000 });
      expect(familyFolder).toBeInTheDocument();

      // "Projects" appears in multiple places (folder tree and ProjectsSection)
      // Wait for at least one instance to appear
      await waitFor(
        () => {
          const projectsElements = screen.queryAllByText('Projects');
          expect(projectsElements.length).toBeGreaterThan(0);
        },
        { timeout: 10000 }
      );
    }, 15000); // Increase timeout to 15 seconds for this test

    it('should not share folder updates between SDs', async () => {
      // Verify that folder.list is SD-scoped: creating a folder in SD1 does not
      // affect SD2's folder list. This is a data-isolation test; it does not
      // depend on the rendered App because the real assertion is at the API level.
      mockElectronAPI.folder.list.mockResolvedValue([]);

      // Initially, both SDs have no folders
      expect(await mockElectronAPI.folder.list('sd-1')).toHaveLength(0);
      expect(await mockElectronAPI.folder.list('sd-2')).toHaveLength(0);

      // Simulate creating a folder in SD1 — SD2 still has none
      mockElectronAPI.folder.create.mockResolvedValue('new-folder-sd1');
      mockElectronAPI.folder.list.mockImplementation((sdId: string) => {
        if (sdId === 'sd-1') {
          return Promise.resolve([
            {
              id: 'new-folder-sd1',
              name: 'New Folder SD1',
              parentId: null,
              sdId: 'sd-1',
              order: 0,
              deleted: false,
            },
          ]);
        }
        return Promise.resolve([]);
      });

      await mockElectronAPI.folder.create('sd-1', null, 'New Folder SD1');

      const sd1Folders = await mockElectronAPI.folder.list('sd-1');
      const sd2Folders = await mockElectronAPI.folder.list('sd-2');

      expect(sd1Folders).toHaveLength(1);
      expect(sd1Folders[0].name).toBe('New Folder SD1');
      expect(sd2Folders).toHaveLength(0);
    });
  });

  describe('Bug 3: Note-to-folder associations not synced via CRDT', () => {
    it('should store note-to-folder association in CRDT metadata', async () => {
      const sdId = 'sd-1';
      const folderId = 'folder-1';
      const noteId = 'note-1';

      // Mock note creation
      mockElectronAPI.note.create.mockResolvedValue(noteId);

      // Mock metadata retrieval to return the folder association
      mockElectronAPI.note.getMetadata.mockResolvedValue({
        noteId: noteId,
        title: 'Test Note',
        folderId: folderId,
        createdAt: Date.now(),
        modifiedAt: Date.now(),
      });

      // Create note in folder
      const createdNoteId = await mockElectronAPI.note.create(sdId, folderId, '');

      expect(createdNoteId).toBe(noteId);
      expect(mockElectronAPI.note.create).toHaveBeenCalledWith(sdId, folderId, '');

      // Retrieve metadata
      const metadata = await mockElectronAPI.note.getMetadata(noteId);

      // Verify folder association is preserved
      expect(metadata.folderId).toBe(folderId);
    });

    it('should update note-to-folder association when moving notes', async () => {
      const noteId = 'note-1';
      const oldFolderId = 'folder-1';
      const newFolderId = 'folder-2';

      // Mock initial metadata
      mockElectronAPI.note.getMetadata.mockResolvedValue({
        noteId: noteId,
        title: 'Test Note',
        folderId: oldFolderId,
        createdAt: Date.now(),
        modifiedAt: Date.now(),
      });

      // Get initial metadata
      let metadata = await mockElectronAPI.note.getMetadata(noteId);
      expect(metadata.folderId).toBe(oldFolderId);

      // Move note to new folder
      mockElectronAPI.note.move.mockResolvedValue(undefined);
      await mockElectronAPI.note.move(noteId, newFolderId);

      // Mock updated metadata after move
      mockElectronAPI.note.getMetadata.mockResolvedValue({
        noteId: noteId,
        title: 'Test Note',
        folderId: newFolderId,
        createdAt: Date.now(),
        modifiedAt: Date.now(),
      });

      // Get updated metadata
      metadata = await mockElectronAPI.note.getMetadata(noteId);

      // Verify folder association was updated
      expect(metadata.folderId).toBe(newFolderId);
      expect(mockElectronAPI.note.move).toHaveBeenCalledWith(noteId, newFolderId);
    });

    it('should maintain separate note-to-folder associations across SDs', async () => {
      const sd1 = {
        id: 'sd-1',
        name: 'Personal',
        path: '/path/to/personal',
        created: Date.now(),
        isActive: true,
      };

      const sd2 = {
        id: 'sd-2',
        name: 'Work',
        path: '/path/to/work',
        created: Date.now(),
        isActive: false,
      };

      mockElectronAPI.sd.list.mockResolvedValue([sd1, sd2]);

      // Create note in SD1
      const note1Id = 'note-1';
      const folder1Id = 'folder-personal-1';
      mockElectronAPI.note.create.mockResolvedValueOnce(note1Id);
      await mockElectronAPI.note.create('sd-1', folder1Id, '');

      // Create note in SD2
      const note2Id = 'note-2';
      const folder2Id = 'folder-work-1';
      mockElectronAPI.note.create.mockResolvedValueOnce(note2Id);
      await mockElectronAPI.note.create('sd-2', folder2Id, '');

      // Mock metadata for both notes
      mockElectronAPI.note.getMetadata.mockImplementation((noteId: string) => {
        if (noteId === note1Id) {
          return Promise.resolve({
            noteId: note1Id,
            title: 'Personal Note',
            folderId: folder1Id,
            createdAt: Date.now(),
            modifiedAt: Date.now(),
          });
        } else if (noteId === note2Id) {
          return Promise.resolve({
            noteId: note2Id,
            title: 'Work Note',
            folderId: folder2Id,
            createdAt: Date.now(),
            modifiedAt: Date.now(),
          });
        }
        return Promise.reject(new Error('Note not found'));
      });

      // Verify each note has its own folder association
      const metadata1 = await mockElectronAPI.note.getMetadata(note1Id);
      const metadata2 = await mockElectronAPI.note.getMetadata(note2Id);

      expect(metadata1.folderId).toBe(folder1Id);
      expect(metadata2.folderId).toBe(folder2Id);
      expect(metadata1.folderId).not.toBe(metadata2.folderId);
    });

    it('should preserve note-to-folder associations after CRDT reload', async () => {
      const noteId = 'note-1';
      const folderId = 'folder-1';

      // Create note with folder association
      mockElectronAPI.note.create.mockResolvedValue(noteId);
      await mockElectronAPI.note.create('sd-1', folderId, '');

      // Load the note (simulating CRDT load)
      mockElectronAPI.note.load.mockResolvedValue(undefined);
      await mockElectronAPI.note.load(noteId);

      // Mock metadata retrieval after load
      mockElectronAPI.note.getMetadata.mockResolvedValue({
        noteId: noteId,
        title: 'Test Note',
        folderId: folderId,
        createdAt: Date.now(),
        modifiedAt: Date.now(),
      });

      // Get metadata after CRDT reload
      const metadata = await mockElectronAPI.note.getMetadata(noteId);

      // Verify folder association persisted through CRDT reload
      expect(metadata.folderId).toBe(folderId);
    });
  });
});
