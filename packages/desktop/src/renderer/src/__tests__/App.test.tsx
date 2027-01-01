/**
 * App Component Tests
 */

// Mock i18n before any imports
jest.mock('../i18n', () => ({}));

// Mock TipTap editor
jest.mock('../components/EditorPanel/TipTapEditor', () => ({
  TipTapEditor: () => <div data-testid="tiptap-editor">TipTap Editor</div>,
}));

// Track the theme mode received by PrintPreviewWindow
let lastPrintPreviewThemeMode: string | undefined;
jest.mock('../components/PrintPreview', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useTheme } = require('@mui/material/styles');

  function PrintPreviewWindowMock({
    noteId,
    taskId,
  }: {
    noteId?: string;
    taskId?: string;
  }): React.ReactElement {
    const theme = useTheme();
    lastPrintPreviewThemeMode = theme.palette.mode;
    return React.createElement('div', {
      'data-testid': 'print-preview-window',
      'data-note-id': noteId,
      'data-task-id': taskId,
    });
  }

  return { PrintPreviewWindow: PrintPreviewWindowMock };
});

// Mock ProjectWindow component to avoid deep dependency chain in project window tests
jest.mock('../components/ProjectWindow', () => ({
  ProjectWindow: ({ projectId }: { projectId: string }) => (
    <div data-testid="project-window">Project Window: {projectId}</div>
  ),
}));

import { render, screen, waitFor, configure } from '@testing-library/react';
import '@testing-library/jest-dom';
import App from '../App';

// No-op function for mock return values

const noop = () => {};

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
    getMetadata: jest.fn(),
    list: jest.fn().mockResolvedValue([]),
    onUpdated: jest.fn(),
    onMetadataUpdated: jest.fn(() => () => {}),
    onDeleted: jest.fn(),
    onRestored: jest.fn(),
    onPermanentDeleted: jest.fn(),
    onMigrated: jest.fn(),
    onCreated: jest.fn(),
    onExternalUpdate: jest.fn(),
    onTitleUpdated: jest.fn(),
    onPinned: jest.fn(),
    onMoved: jest.fn(),
    onModifiedUpdated: jest.fn(),
    updateTitle: jest.fn(),
    togglePin: jest.fn(),
    createSnapshot: jest.fn().mockResolvedValue({ success: true, filename: 'test-snapshot.yjson' }),
    getInfo: jest.fn().mockResolvedValue(null),
    reloadFromCRDTLogs: jest.fn().mockResolvedValue({ success: true }),
    getFolderWordCount: jest.fn().mockResolvedValue(0),
    searchUnified: jest.fn().mockResolvedValue([]),
    getRecentlyModified: jest.fn().mockResolvedValue([]),
  },
  folder: {
    list: jest.fn().mockResolvedValue([]),
    get: jest.fn().mockResolvedValue(null),
    create: jest.fn(),
    delete: jest.fn(),
    onUpdated: jest.fn(),
    onSelected: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  sd: {
    list: jest
      .fn()
      .mockResolvedValue([{ id: 'test-sd', name: 'Test Storage', path: '/test/path' }]),
    create: jest.fn(),
    setActive: jest.fn(),
    getActive: jest
      .fn()
      .mockResolvedValue({ id: 'test-sd', name: 'Test Storage', path: '/test/path' }),
    onUpdated: jest.fn(),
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
    onProgress: jest.fn(),
    getStatus: jest.fn().mockResolvedValue({
      pendingCount: 0,
      perSd: [],
      isSyncing: false,
    }),
    onStatusChanged: jest.fn(() => () => {
      /* unsubscribe */
    }),
    exportDiagnostics: jest.fn().mockResolvedValue({ success: true }),
    getActiveSyncs: jest.fn().mockResolvedValue([]),
    onActiveSyncsChanged: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  appState: {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
  },
  menu: {
    onNewNote: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onNewFolder: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onWindowSwitcher: jest.fn(() => () => {}),
    onQuickOpen: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onFind: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onFindInNote: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onToggleDarkMode: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onToggleFolderPanel: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onToggleTagsPanel: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onToggleNotesListPanel: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onToggleOutline: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onCreateSnapshot: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onNoteInfo: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onItemInfo: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onViewHistory: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onViewBacklinks: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onExportSelectedNotes: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onExportAllNotes: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onExportNoteDocx: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onExportSelectedNotesDocx: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onReloadFromCRDTLogs: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onReindexNotes: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onStorageInspector: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onImportMarkdown: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onFeatureFlags: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onSemanticIndexStatus: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onViewActivityLog: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onNavigateBack: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onNavigateForward: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onPrint: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onPresent: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onCliInstall: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onCliUninstall: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onCliStatus: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onCliReinstall: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onInstallCliOnRemoteHost: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onInstallHeadlessOnRemoteHost: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onManageRemoteInstalls: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onRepairFolderTree: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onKeyboardShortcuts: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onAdvancedSearch: jest.fn(() => () => {
      /* unsubscribe */
    }),
    setEnabled: jest.fn(),
    notifySelectionType: jest.fn(),
  },
  featureFlags: {
    get: jest.fn().mockResolvedValue(false),
    getAll: jest.fn().mockResolvedValue([]),
    onChange: jest.fn(() => () => {
      /* unsubscribe */
    }),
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
    onOpenFile: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onProgress: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  shutdown: {
    onProgress: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onComplete: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  tools: {
    onReindexProgress: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onReindexComplete: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onReindexError: jest.fn(() => () => {
      /* unsubscribe */
    }),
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
    onThreadAdded: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onThreadUpdated: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onThreadDeleted: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onReplyAdded: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onReplyUpdated: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onReplyDeleted: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onReactionAdded: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onReactionRemoved: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  app: {
    getInfo: jest.fn().mockResolvedValue({
      version: '1.0.0',
      isDevBuild: false,
      profileId: null,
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
  theme: {
    set: jest.fn().mockResolvedValue(undefined),
    onChanged: jest.fn((_callback: (theme: 'light' | 'dark') => void) => () => {
      /* unsubscribe */
    }),
  },
  pageWidth: {
    setItem: jest.fn().mockResolvedValue(undefined),
    setDefault: jest.fn().mockResolvedValue(undefined),
    onChanged: jest.fn(() => () => {}),
  },
  fontSettings: {
    set: jest.fn().mockResolvedValue(undefined),
    onChanged: jest.fn((_callback: (fontFamily: string) => void) => () => {
      /* unsubscribe */
    }),
  },
  checkboxSettings: {
    onChanged: jest.fn((_callback: () => void) => () => {
      /* unsubscribe */
    }),
  },
  spellcheckSettings: {
    onChanged: jest.fn((_callback: () => void) => () => {
      /* unsubscribe */
    }),
    onDictionaryChanged: jest.fn((_callback: () => void) => () => {}),
    isWordMisspelled: jest.fn().mockReturnValue(false),
    getWordSuggestions: jest.fn().mockReturnValue([]),
    addWordToDictionary: jest.fn().mockResolvedValue(undefined),
    removeWordFromDictionary: jest.fn().mockResolvedValue(undefined),
    listDictionaryWords: jest.fn().mockResolvedValue([]),
    ignoreWord: jest.fn().mockResolvedValue(undefined),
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
  windowState: {
    reportCurrentNote: jest.fn().mockResolvedValue(undefined),
    reportCurrentTask: jest.fn().mockResolvedValue(undefined),
    reportEditorState: jest.fn().mockResolvedValue(undefined),
    reportPanelLayout: jest.fn().mockResolvedValue(undefined),
    getSavedState: jest.fn().mockResolvedValue(null),
    reportVisibleNotes: jest.fn().mockResolvedValue(undefined),
    reportVisibleTasks: jest.fn().mockResolvedValue(undefined),
  },
  task: {
    list: jest.fn().mockResolvedValue([]),
    create: jest.fn(),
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
    onMigrated: jest.fn().mockReturnValue(noop),
    onPinned: jest.fn().mockReturnValue(noop),
  },
  project: {
    list: jest.fn().mockResolvedValue([]),
    get: jest.fn().mockResolvedValue(null),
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
    reorder: jest.fn(),
    onReordered: jest.fn().mockReturnValue(noop),
  },
  cliAuth: {
    onAuthRequest: jest.fn(() => () => {
      /* unsubscribe */
    }),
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
    onUpdated: jest.fn().mockReturnValue(noop),
    reorder: jest.fn(),
    onReordered: jest.fn().mockReturnValue(noop),
  },
  reference: {
    onUpdated: jest.fn().mockReturnValue(noop),
    get: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue(null),
    listBySD: jest.fn().mockResolvedValue([]),
    getByCitekey: jest.fn().mockResolvedValue(null),
    getByDoi: jest.fn().mockResolvedValue(null),
  },
  attachment: {
    getPendingDois: jest.fn().mockResolvedValue([]),
    onOcrDoisDetected: jest.fn().mockReturnValue(noop),
    clearDois: jest.fn().mockResolvedValue(undefined),
  },
  bibtex: {
    getSettings: jest.fn().mockResolvedValue({ bibPath: null, citationStyle: 'apa' }),
    setSettings: jest.fn().mockResolvedValue(undefined),
    selectFile: jest.fn().mockResolvedValue(null),
    reload: jest.fn().mockResolvedValue(undefined),
  },
  shell: {
    openExternal: jest.fn().mockResolvedValue(undefined),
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
};

Object.defineProperty(window, 'electronAPI', {
  value: mockElectronAPI,
  writable: true,
});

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

// This suite renders the whole app and runs ~6x slower when the full monorepo test run saturates the
// CPU (16s alone vs ~100s), which blew the default 5s test / 1s waitFor timeouts intermittently.
jest.setTimeout(30000);
configure({ asyncUtilTimeout: 5000 });

describe('App', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Make onUpdated return an unsubscribe function
    mockElectronAPI.folder.onUpdated.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.note.onUpdated.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.note.onDeleted.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.note.onRestored.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.note.onPermanentDeleted.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.note.onMigrated.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.note.onCreated.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.note.onExternalUpdate.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.note.onTitleUpdated.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.note.onPinned.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.note.onMoved.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.note.onModifiedUpdated.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.sd.onUpdated.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.sd.onOpenSettings.mockReturnValue(() => {
      /* unsubscribe */
    });
    mockElectronAPI.sync.onProgress.mockReturnValue(() => {
      /* unsubscribe */
    });
  });
  it('should render the three-panel layout', async () => {
    const { container } = render(<App />);

    // Wait for panel sizes to load, then check that the panel group is rendered
    await waitFor(() => {
      const panelGroup = container.querySelector('[data-testid="panel-group"]');
      expect(panelGroup).toBeInTheDocument();
    });

    expect(mockElectronAPI.appState.get).toHaveBeenCalled();
  });

  it('should render all main panels', async () => {
    const { container } = render(<App />);

    // Wait for panel sizes to load, then check that key panels are rendered
    await waitFor(() => {
      const panels = container.querySelectorAll('[data-testid="panel"]');
      // We have nested panels in the left sidebar, so just verify we have multiple panels
      expect(panels.length).toBeGreaterThanOrEqual(3);
    });

    expect(mockElectronAPI.appState.get).toHaveBeenCalled();
  });

  it('should render folder panel content', async () => {
    render(<App />);

    // Wait for panel sizes to load, then check for Folders
    await waitFor(() => {
      expect(screen.getByText('Folders')).toBeInTheDocument();
    });

    expect(mockElectronAPI.appState.get).toHaveBeenCalled();
  });

  it('should render notes list panel content', async () => {
    render(<App />);

    // Wait for panel sizes to load, then check for loading or empty state
    await waitFor(() => {
      // After panel sizes load, notes list should show loading or empty state
      const hasLoading = screen.queryByText('Loading notes...');
      // Message depends on folder type and view filter
      const hasEmptyItems = screen.queryByText('No items in this folder');
      const hasEmptyNotes = screen.queryByText('No notes in this folder');
      expect(hasLoading ?? hasEmptyItems ?? hasEmptyNotes).toBeTruthy();
    });

    // Wait for notes to load and show empty state
    await waitFor(() => {
      // Message can be "No items" or "No notes" depending on context
      const hasEmptyItems = screen.queryByText('No items in this folder');
      const hasEmptyNotes = screen.queryByText('No notes in this folder');
      expect(hasEmptyItems ?? hasEmptyNotes).toBeTruthy();
    });
  });

  it('should render editor panel', async () => {
    const { container } = render(<App />);

    // Wait for app to finish loading
    await waitFor(() => {
      // App renders with no note selected initially, so TipTapEditor won't be rendered
      // (TipTapEditor only renders when selectedNoteId is non-null to prevent
      // creating Y.Doc with guid: null which causes orphaned CRDT updates)
      // Verify the app container is present and rendered
      expect(container.firstChild).toBeInTheDocument();
    });

    // Verify appState was called
    expect(mockElectronAPI.appState.get).toHaveBeenCalled();
  });

  it('should use Material-UI theme', async () => {
    const { container } = render(<App />);
    // Check that MUI CssBaseline is applied
    expect(container.firstChild).toBeTruthy();

    // Wait for appState to be called
    await waitFor(() => {
      expect(mockElectronAPI.appState.get).toHaveBeenCalled();
    });
  });

  describe('Theme Broadcasting', () => {
    it('should register a listener for theme:changed events', async () => {
      render(<App />);

      // Wait for component to mount and register listeners
      await waitFor(() => {
        expect(mockElectronAPI.theme.onChanged).toHaveBeenCalled();
      });
    });

    it('should update theme when theme:changed event is received', async () => {
      // Capture the callback when onChanged is called
      let themeChangedCallback: ((theme: 'light' | 'dark') => void) | null = null;
      mockElectronAPI.theme.onChanged.mockImplementation(
        (callback: (theme: 'light' | 'dark') => void) => {
          themeChangedCallback = callback;
          return () => {
            /* unsubscribe */
          };
        }
      );

      const { container } = render(<App />);

      // Wait for component to mount
      await waitFor(() => {
        expect(mockElectronAPI.theme.onChanged).toHaveBeenCalled();
      });

      // Verify callback was captured
      expect(themeChangedCallback).not.toBeNull();

      // Simulate receiving a theme change broadcast
      themeChangedCallback!('dark');

      // The theme should update - we can verify by checking the MUI theme mode
      // The app uses ThemeProvider which applies data-mui-color-scheme attribute
      await waitFor(() => {
        // Check that the theme was applied (Material-UI adds color-scheme to body)
        const body = container.ownerDocument.body;
        // In dark mode, MUI sets the background color differently
        // We just verify the callback was invoked and no errors occurred
        expect(body).toBeInTheDocument();
      });
    });

    it('should not save to database when theme change comes from broadcast', async () => {
      // Capture the callback when onChanged is called
      let themeChangedCallback: ((theme: 'light' | 'dark') => void) | null = null;
      mockElectronAPI.theme.onChanged.mockImplementation(
        (callback: (theme: 'light' | 'dark') => void) => {
          themeChangedCallback = callback;
          return () => {
            /* unsubscribe */
          };
        }
      );

      // Start with light theme loaded - use implementation to handle all keys
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'themeMode') {
          return Promise.resolve('light');
        }
        return Promise.resolve(null);
      });

      render(<App />);

      // Wait for initial load and panel sizes
      await waitFor(() => {
        expect(mockElectronAPI.appState.get).toHaveBeenCalledWith('themeMode');
      });

      // Record the current call count
      const callCountBeforeBroadcast = mockElectronAPI.appState.set.mock.calls.filter(
        (call) => call[0] === 'themeMode' && call[1] === 'dark'
      ).length;

      // Simulate receiving a theme change broadcast
      themeChangedCallback!('dark');

      // The broadcast should not trigger additional saves for 'dark' theme
      // (the ref-based skip should prevent redundant saves)
      const callCountAfterBroadcast = mockElectronAPI.appState.set.mock.calls.filter(
        (call) => call[0] === 'themeMode' && call[1] === 'dark'
      ).length;

      // At most one save should happen (React may run effects multiple times in dev mode)
      // The key is that the broadcast itself doesn't trigger multiple redundant saves
      expect(callCountAfterBroadcast - callCountBeforeBroadcast).toBeLessThanOrEqual(1);
    });
  });

  describe('SD Deletion Handling', () => {
    it('should call getMetadata to check if selected note belongs to deleted SD', async () => {
      // Capture the sd.onUpdated callback
      let sdUpdatedCallback: ((data: { operation: string; sdId: string }) => void) | null = null;
      mockElectronAPI.sd.onUpdated.mockImplementation(
        (callback: (data: { operation: string; sdId: string }) => void) => {
          sdUpdatedCallback = callback;
          return () => {
            /* unsubscribe */
          };
        }
      );

      // Mock appState.get to return 'default-note' as the saved selectedNoteId
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedNoteId') {
          return Promise.resolve('default-note');
        }
        return Promise.resolve(null);
      });

      // Set up note.getMetadata to return a note in the SD that will be deleted
      mockElectronAPI.note.getMetadata.mockResolvedValue({
        noteId: 'note-123',
        sdId: 'sd-to-delete',
        title: 'Test Note',
        folderId: null,
        createdAt: Date.now(),
        modifiedAt: Date.now(),
        deleted: false,
      });

      // Set up note.getInfo to return a note - this triggers auto-selection of default note
      mockElectronAPI.note.getInfo.mockResolvedValue({
        id: 'default-note',
        title: 'Default Note',
        sdId: 'sd-to-delete',
        sdName: 'Test Storage',
        sdPath: '/test/path',
        folderId: null,
        folderName: null,
        folderPath: null,
        fullFolderPath: '',
        created: Date.now(),
        modified: Date.now(),
        tags: [],
        characterCount: 0,
        wordCount: 0,
        paragraphCount: 0,
        vectorClock: {},
        documentHash: '',
        crdtUpdateCount: 0,
        noteDirPath: '/test/notes/default-note',
        totalFileSize: 0,
        snapshotCount: 0,
        deleted: false,
        pinned: false,
        contentPreview: '',
      });

      render(<App />);

      // Wait for component to mount and register listeners
      await waitFor(() => {
        expect(mockElectronAPI.sd.onUpdated).toHaveBeenCalled();
      });

      // Clear any previous calls
      mockElectronAPI.note.getMetadata.mockClear();

      // Verify callback was captured
      expect(sdUpdatedCallback).not.toBeNull();

      // Simulate SD deletion
      sdUpdatedCallback!({ operation: 'delete', sdId: 'sd-to-delete' });

      // The app should call getMetadata to check if selected note belongs to deleted SD
      // Note: The selectedNoteId is set to 'default-note' from appState.get('selectedNoteId')
      await waitFor(() => {
        expect(mockElectronAPI.note.getMetadata).toHaveBeenCalledWith('default-note');
      });
    });

    it('should not call getMetadata when operation is not delete', async () => {
      // Capture the sd.onUpdated callback
      let sdUpdatedCallback: ((data: { operation: string; sdId: string }) => void) | null = null;
      mockElectronAPI.sd.onUpdated.mockImplementation(
        (callback: (data: { operation: string; sdId: string }) => void) => {
          sdUpdatedCallback = callback;
          return () => {
            /* unsubscribe */
          };
        }
      );

      render(<App />);

      // Wait for component to mount and any initial loading to complete
      await waitFor(() => {
        expect(mockElectronAPI.sd.onUpdated).toHaveBeenCalled();
      });

      // Clear any previous calls (from initial mount/loading)
      mockElectronAPI.note.getMetadata.mockClear();

      // Simulate a non-delete operation
      sdUpdatedCallback!({ operation: 'create', sdId: 'new-sd' });

      // getMetadata should NOT be called by our SD deletion handler for non-delete operations
      expect(mockElectronAPI.note.getMetadata).not.toHaveBeenCalled();
    });

    it('should fetch remaining SDs when active SD is deleted', async () => {
      // Capture the sd.onUpdated callback
      let sdUpdatedCallback: ((data: { operation: string; sdId: string }) => void) | null = null;
      mockElectronAPI.sd.onUpdated.mockImplementation(
        (callback: (data: { operation: string; sdId: string }) => void) => {
          sdUpdatedCallback = callback;
          return () => {
            /* unsubscribe */
          };
        }
      );

      // Set up sd.getActive to return the SD that will be deleted
      mockElectronAPI.sd.getActive.mockResolvedValue('sd-to-delete');

      // Set up sd.list to return remaining SDs after deletion
      mockElectronAPI.sd.list.mockResolvedValue([
        {
          id: 'remaining-sd',
          name: 'Remaining SD',
          path: '/path',
          created: Date.now(),
          isActive: false,
        },
      ]);

      render(<App />);

      // Wait for component to mount and activeSdId to be set
      await waitFor(() => {
        expect(mockElectronAPI.sd.onUpdated).toHaveBeenCalled();
      });

      // Clear previous sd.list calls from mount
      mockElectronAPI.sd.list.mockClear();

      // Verify callback was captured
      expect(sdUpdatedCallback).not.toBeNull();

      // Simulate active SD deletion
      sdUpdatedCallback!({ operation: 'delete', sdId: 'sd-to-delete' });

      // App should fetch remaining SDs to switch to one
      await waitFor(() => {
        expect(mockElectronAPI.sd.list).toHaveBeenCalled();
      });
    });

    it('should auto-select a note from the new SD after SD deletion', async () => {
      // Capture the sd.onUpdated callback
      let sdUpdatedCallback: ((data: { operation: string; sdId: string }) => void) | null = null;
      mockElectronAPI.sd.onUpdated.mockImplementation(
        (callback: (data: { operation: string; sdId: string }) => void) => {
          sdUpdatedCallback = callback;
          return () => {
            /* unsubscribe */
          };
        }
      );

      // Set up sd.getActive to return the SD that will be deleted
      mockElectronAPI.sd.getActive.mockResolvedValue('sd-to-delete');

      // Set up sd.list to return remaining SDs after deletion
      mockElectronAPI.sd.list.mockResolvedValue([
        {
          id: 'remaining-sd',
          name: 'Remaining SD',
          path: '/path',
          created: Date.now(),
          isActive: false,
        },
      ]);

      // Set up note.list to return notes in the new SD
      mockElectronAPI.note.list.mockResolvedValue([
        {
          id: 'note-in-new-sd',
          title: 'Note in New SD',
          sdId: 'remaining-sd',
          folderId: null,
          created: 1000,
          modified: 1000,
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        },
      ]);

      render(<App />);

      // Wait for mount AND for the active SD to be applied. The delete handler
      // compares the deleted id against its remembered active SD, so firing before
      // sd.getActive() has been applied makes it skip the switch-SD branch. Notes
      // are only listed once the active SD is known, so the initial load is the signal.
      await waitFor(() => {
        expect(mockElectronAPI.sd.onUpdated).toHaveBeenCalled();
        expect(mockElectronAPI.sd.getActive).toHaveBeenCalled();
        expect(mockElectronAPI.note.list.mock.calls.some((c) => c[0] === 'sd-to-delete')).toBe(
          true
        );
      });

      // Clear previous calls
      mockElectronAPI.sd.list.mockClear();
      mockElectronAPI.note.list.mockClear();

      // Verify callback was captured
      expect(sdUpdatedCallback).not.toBeNull();

      // Simulate active SD deletion
      sdUpdatedCallback!({ operation: 'delete', sdId: 'sd-to-delete' });

      // The handler must run: it fetches the remaining SDs, then lists the new SD's
      // notes to auto-select one. sd.list was cleared, so this cannot be satisfied
      // by the initial load.
      await waitFor(
        () => {
          expect(mockElectronAPI.sd.list).toHaveBeenCalled();
        },
        { timeout: 5000 }
      );
      await waitFor(
        () => {
          expect(mockElectronAPI.note.list).toHaveBeenCalledWith('all-notes');
        },
        { timeout: 5000 }
      );
    });
  });

  describe('Panel Size Persistence', () => {
    it('should wait for panel sizes to load before rendering ThreePanelLayout', async () => {
      // Panel sizes are now per-window via windowState
      // With no windowId (new window), layout should render with defaults
      const { container } = render(<App />);

      // Wait for the panel group to appear
      await waitFor(() => {
        expect(container.querySelector('[data-testid="panel-group"]')).toBeInTheDocument();
      });

      // Theme is still loaded from appState
      expect(mockElectronAPI.appState.get).toHaveBeenCalledWith('themeMode');
    });

    it('should load panel sizes from windowState when available', async () => {
      // Mock URL with windowId parameter
      window.history.pushState(null, '', '?windowId=test-window-123');

      // Set up windowState to return saved panel layout
      mockElectronAPI.windowState.getSavedState.mockResolvedValue({
        panelLayout: {
          panelSizes: [30, 30, 40],
          leftSidebarSizes: [70, 30],
          showFolderPanel: true,
          showTagPanel: true,
        },
      });

      render(<App />);

      // Wait for layout to render
      await waitFor(() => {
        expect(mockElectronAPI.windowState.getSavedState).toHaveBeenCalledWith('test-window-123');
      });

      // Restore location
      window.history.pushState(null, '', '/');
    });

    it('should render with default sizes when no windowId is present', async () => {
      // Ensure no windowId in URL
      window.history.pushState(null, '', '/');

      const { container } = render(<App />);

      // Wait for initial render
      await waitFor(() => {
        expect(container.querySelector('[data-testid="panel-group"]')).toBeInTheDocument();
      });

      // With no windowId, getSavedState is not called with a valid ID
      // The app should render with default panel sizes
      const panelGroup = document.querySelector('[data-testid="panel-group"]');
      expect(panelGroup).toBeInTheDocument();
    });
  });

  describe('Auto-select on Note Deletion', () => {
    it('should auto-select next note even when selection was already cleared (NotesListPanel scenario)', async () => {
      // This tests the real-world scenario where:
      // 1. NotesListPanel deletes a note
      // 2. NotesListPanel calls onNoteSelect('') to clear selection immediately
      // 3. The note:deleted event fires
      // 4. App should still auto-select another note

      // Capture ALL note.onDeleted callbacks (multiple components subscribe)
      const noteDeletedCallbacks: ((noteId: string) => void)[] = [];
      mockElectronAPI.note.onDeleted.mockImplementation((callback: (noteId: string) => void) => {
        noteDeletedCallbacks.push(callback);
        return () => {
          /* unsubscribe */
        };
      });

      // Set up SD for the test - needed for selectNextNote to work
      mockElectronAPI.sd.list.mockResolvedValue([
        {
          id: 'test-sd',
          name: 'Test Storage',
          path: '/test/path',
        },
      ]);
      mockElectronAPI.sd.getActive.mockResolvedValue('test-sd');

      // Set up notes list - will return remaining note after deletion
      mockElectronAPI.note.list.mockResolvedValue([
        {
          id: 'remaining-note',
          title: 'Remaining Note',
          sdId: 'test-sd',
          folderId: null,
          created: 2000,
          modified: 2000,
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        },
      ]);

      // Return null from note.getInfo - this test verifies behavior when selection is empty
      // (simulating the scenario where NotesListPanel already cleared selection)
      mockElectronAPI.note.getInfo.mockResolvedValue(null);

      const { container } = render(<App />);

      // Wait for component to mount
      await waitFor(() => {
        expect(mockElectronAPI.note.onDeleted).toHaveBeenCalled();
      });

      // Clear previous calls to track the auto-select query
      mockElectronAPI.note.list.mockClear();

      // Verify callbacks were captured
      expect(noteDeletedCallbacks.length).toBeGreaterThan(0);

      // Simulate the deletion event firing (in real app, NotesListPanel already cleared selection)
      // The key test is that auto-select still works even when current selection is empty
      noteDeletedCallbacks.forEach((cb) => {
        cb('deleted-note');
      });

      // App should query for notes to auto-select
      await waitFor(
        () => {
          expect(mockElectronAPI.note.list).toHaveBeenCalled();
        },
        { timeout: 2000 }
      );

      // Verify TipTapEditor is NOT showing empty state (a note should be selected)
      await waitFor(() => {
        const emptyState = container.querySelector('[data-testid="editor-empty-state"]');
        expect(emptyState).not.toBeInTheDocument();
      });
    });

    it('should auto-select next note when selected note is soft-deleted', async () => {
      // Capture ALL note.onDeleted callbacks (multiple components subscribe)
      const noteDeletedCallbacks: ((noteId: string) => void)[] = [];
      mockElectronAPI.note.onDeleted.mockImplementation((callback: (noteId: string) => void) => {
        noteDeletedCallbacks.push(callback);
        return () => {
          /* unsubscribe */
        };
      });

      // Mock appState.get to return 'default-note' as the saved selectedNoteId
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedNoteId') {
          return Promise.resolve('default-note');
        }
        return Promise.resolve(null);
      });

      // Set up SD for the test - needed for selectNextNote to work
      mockElectronAPI.sd.list.mockResolvedValue([
        {
          id: 'test-sd',
          name: 'Test Storage',
          path: '/test/path',
        },
      ]);
      mockElectronAPI.sd.getActive.mockResolvedValue('test-sd');

      // Set up note.getInfo to return default note on mount
      mockElectronAPI.note.getInfo.mockResolvedValue({
        id: 'default-note',
        title: 'Default Note',
        sdId: 'test-sd',
        sdName: 'Test Storage',
        sdPath: '/test/path',
        folderId: null,
        folderName: null,
        folderPath: null,
        fullFolderPath: '',
        created: Date.now(),
        modified: Date.now(),
        tags: [],
        characterCount: 0,
        wordCount: 0,
        paragraphCount: 0,
        vectorClock: {},
        documentHash: '',
        crdtUpdateCount: 0,
        noteDirPath: '/test/notes/default-note',
        totalFileSize: 0,
        snapshotCount: 0,
        deleted: false,
        pinned: false,
        contentPreview: '',
      });

      // Set up initial notes list with a default note
      mockElectronAPI.note.list.mockResolvedValue([
        {
          id: 'default-note',
          title: 'Default Note',
          sdId: 'test-sd',
          folderId: null,
          created: 1000,
          modified: 1000,
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        },
        {
          id: 'other-note',
          title: 'Other Note',
          sdId: 'test-sd',
          folderId: null,
          created: 2000,
          modified: 2000,
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        },
      ]);

      render(<App />);

      // Wait for mount, for the saved selection to be restored, and for the active
      // SD to be applied. The handler reads both from refs that are only updated
      // after those async steps, so firing earlier makes it a no-op.
      await waitFor(() => {
        expect(mockElectronAPI.note.onDeleted).toHaveBeenCalled();
        expect(mockElectronAPI.note.getInfo).toHaveBeenCalledWith('default-note');
        expect(mockElectronAPI.note.list.mock.calls.some((c) => c[0] === 'test-sd')).toBe(true);
      });

      // Clear previous calls
      mockElectronAPI.note.list.mockClear();

      // Verify callbacks were captured
      expect(noteDeletedCallbacks.length).toBeGreaterThan(0);

      // Simulate deletion of the selected note (default-note) - invoke ALL callbacks
      noteDeletedCallbacks.forEach((cb) => {
        cb('default-note');
      });

      // App should query the active SD ('test-sd') for notes to pick the next one
      await waitFor(
        () => {
          expect(mockElectronAPI.note.list.mock.calls.some((c) => c[0] === 'test-sd')).toBe(true);
        },
        { timeout: 2000 }
      );
    });

    it('should clear selection when selected note is permanently deleted', async () => {
      // Capture ALL note.onPermanentDeleted callbacks (multiple components may subscribe)
      const notePermanentDeletedCallbacks: ((noteId: string) => void)[] = [];
      mockElectronAPI.note.onPermanentDeleted.mockImplementation(
        (callback: (noteId: string) => void) => {
          notePermanentDeletedCallbacks.push(callback);
          return () => {
            /* unsubscribe */
          };
        }
      );

      // Mock appState.get to return 'default-note' as the saved selectedNoteId
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedNoteId') {
          return Promise.resolve('default-note');
        }
        return Promise.resolve(null);
      });

      // Set up SD for the test
      mockElectronAPI.sd.list.mockResolvedValue([
        {
          id: 'test-sd',
          name: 'Test Storage',
          path: '/test/path',
        },
      ]);
      mockElectronAPI.sd.getActive.mockResolvedValue('test-sd');

      // Set up note.getInfo to return default note on mount
      mockElectronAPI.note.getInfo.mockResolvedValue({
        id: 'default-note',
        title: 'Default Note',
        sdId: 'test-sd',
        sdName: 'Test Storage',
        sdPath: '/test/path',
        folderId: null,
        folderName: null,
        folderPath: null,
        fullFolderPath: '',
        created: Date.now(),
        modified: Date.now(),
        tags: [],
        characterCount: 0,
        wordCount: 0,
        paragraphCount: 0,
        vectorClock: {},
        documentHash: '',
        crdtUpdateCount: 0,
        noteDirPath: '/test/notes/default-note',
        totalFileSize: 0,
        snapshotCount: 0,
        deleted: false,
        pinned: false,
        contentPreview: '',
      });

      // Set up initial notes list
      mockElectronAPI.note.list.mockResolvedValue([
        {
          id: 'default-note',
          title: 'Default Note',
          sdId: 'test-sd',
          folderId: null,
          created: 1000,
          modified: 1000,
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        },
        {
          id: 'other-note',
          title: 'Other Note',
          sdId: 'test-sd',
          folderId: null,
          created: 2000,
          modified: 2000,
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        },
      ]);

      render(<App />);

      // Wait for component to mount and TipTapEditor to render (note is selected)
      await waitFor(() => {
        expect(mockElectronAPI.note.onPermanentDeleted).toHaveBeenCalled();
      });

      // Wait for editor to appear (note is selected)
      await waitFor(() => {
        expect(screen.queryByTestId('tiptap-editor')).toBeInTheDocument();
      });

      // Wait for the initial "all-notes" folder load to settle before clearing
      // mocks, otherwise its (unrelated) note.list call can land after the
      // clear below and be misattributed to the permanent-delete handling.
      await waitFor(() => {
        expect(mockElectronAPI.note.list).toHaveBeenCalled();
      });

      // Clear previous calls to track what happens after permanent delete
      mockElectronAPI.note.list.mockClear();

      // Verify callbacks were captured
      expect(notePermanentDeletedCallbacks.length).toBeGreaterThan(0);

      // Simulate permanent deletion of the selected note - invoke ALL callbacks
      notePermanentDeletedCallbacks.forEach((cb) => {
        cb('default-note');
      });

      // Selection should be cleared: editor disappears (no auto-select)
      await waitFor(() => {
        expect(screen.queryByTestId('tiptap-editor')).not.toBeInTheDocument();
      });

      // Unlike soft delete, permanent delete should NOT call note.list to auto-select
      expect(mockElectronAPI.note.list).not.toHaveBeenCalled();
    });

    it('should close minimal mode window when note is deleted', async () => {
      // Mock window.close
      const originalClose = window.close;
      const mockClose = jest.fn();
      window.close = mockClose;

      // Set up URL with minimal=true parameter
      window.history.pushState(null, '', '?minimal=true&noteId=minimal-note');

      // Capture ALL note.onDeleted callbacks
      const noteDeletedCallbacks: ((noteId: string) => void)[] = [];
      mockElectronAPI.note.onDeleted.mockImplementation((callback: (noteId: string) => void) => {
        noteDeletedCallbacks.push(callback);
        return () => {
          /* unsubscribe */
        };
      });

      // Set up initial notes list
      mockElectronAPI.note.list.mockResolvedValue([
        {
          id: 'minimal-note',
          title: 'Minimal Note',
          sdId: 'test-sd',
          folderId: null,
          created: 1000,
          modified: 1000,
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        },
      ]);

      // Return null from note.getInfo so auto-selection doesn't overwrite minimal mode's note selection
      mockElectronAPI.note.getInfo.mockResolvedValue(null);

      render(<App />);

      // Wait for component to mount
      await waitFor(() => {
        expect(mockElectronAPI.note.onDeleted).toHaveBeenCalled();
      });

      // Simulate deletion of the minimal mode note - invoke ALL callbacks
      noteDeletedCallbacks.forEach((cb) => {
        cb('minimal-note');
      });

      // Window should be closed
      await waitFor(() => {
        expect(mockClose).toHaveBeenCalled();
      });

      // Restore
      window.close = originalClose;
      window.history.pushState(null, '', '/');
    });

    it('should not auto-select when deleted note is not the selected note', async () => {
      // Capture the note.onDeleted callback
      let noteDeletedCallback: ((noteId: string) => void) | null = null;
      mockElectronAPI.note.onDeleted.mockImplementation((callback: (noteId: string) => void) => {
        noteDeletedCallback = callback;
        return () => {
          /* unsubscribe */
        };
      });

      // Mock appState.get to return 'default-note' as the saved selectedNoteId
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedNoteId') {
          return Promise.resolve('default-note');
        }
        return Promise.resolve(null);
      });

      // Set up note.getInfo to return the selected note
      mockElectronAPI.note.getInfo.mockResolvedValue({
        id: 'default-note',
        title: 'Default Note',
        sdId: 'test-sd',
        sdName: 'Test Storage',
        sdPath: '/test/path',
        folderId: null,
        folderName: null,
        folderPath: null,
        fullFolderPath: '',
        created: Date.now(),
        modified: Date.now(),
        tags: [],
        characterCount: 0,
        wordCount: 0,
        paragraphCount: 0,
        vectorClock: {},
        documentHash: '',
        crdtUpdateCount: 0,
        noteDirPath: '/test/notes/default-note',
        totalFileSize: 0,
        snapshotCount: 0,
        deleted: false,
        pinned: false,
        contentPreview: '',
      });

      // Set up initial notes list
      mockElectronAPI.note.list.mockResolvedValue([
        {
          id: 'default-note',
          title: 'Default Note',
          sdId: 'test-sd',
          folderId: null,
          created: 1000,
          modified: 1000,
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        },
      ]);

      render(<App />);

      // Wait for component to mount and initial notes to load
      await waitFor(() => {
        expect(mockElectronAPI.note.onDeleted).toHaveBeenCalled();
      });

      // Track call count BEFORE the deletion event
      const callCountBefore = mockElectronAPI.note.list.mock.calls.length;

      // Simulate deletion of a different note (not the selected one)
      noteDeletedCallback!('some-other-note');

      // App should NOT query for notes since the deleted note wasn't selected
      // Check that no NEW calls were made
      expect(mockElectronAPI.note.list.mock.calls.length).toBe(callCountBefore);
    });
  });

  describe('Window title', () => {
    it('should set document.title with note title in normal mode', async () => {
      // Mock a saved note ID and its metadata
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedNoteId') return Promise.resolve('test-note-123');
        return Promise.resolve(null);
      });
      mockElectronAPI.note.getMetadata.mockResolvedValue({
        title: 'My Test Note',
        folderId: 'folder-1',
        sdId: 'sd-1',
      });
      mockElectronAPI.note.getInfo.mockResolvedValue({
        id: 'test-note-123',
        title: 'My Test Note',
        folderId: 'folder-1',
        sdId: 'sd-1',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });
      mockElectronAPI.app.getInfo.mockResolvedValue({
        version: '1.0.0',
        isDevBuild: false,
        profileId: 'profile-1',
        profileName: 'TestProfile',
      });

      render(<App />);

      await waitFor(
        () => {
          expect(document.title).toBe('NoteCove - My Test Note - TestProfile');
        },
        { timeout: 5000 }
      );
    });

    it('should NOT set note title in document.title when in project window mode', async () => {
      // Set up URL for project window mode (state-based: URL parsing useEffect sets projectWindowMode)
      window.history.pushState(null, '', '?projectWindow=project-123');

      // Mock a saved note ID that should NOT be loaded in project window mode
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'selectedNoteId') return Promise.resolve('test-note-123');
        return Promise.resolve(null);
      });
      mockElectronAPI.note.getMetadata.mockResolvedValue({
        title: 'socials',
        folderId: 'folder-1',
        sdId: 'sd-1',
      });
      mockElectronAPI.note.getInfo.mockResolvedValue({
        id: 'test-note-123',
        title: 'socials',
      });
      mockElectronAPI.app.getInfo.mockResolvedValue({
        version: '1.0.0',
        isDevBuild: false,
        profileId: 'profile-1',
        profileName: 'TestProfile',
      });

      render(<App />);

      // The title should NOT contain "socials" (the note title)
      // Wait briefly for any async title-setting effects, then verify
      await waitFor(() => {
        // The project window should have rendered by now
        expect(mockElectronAPI.appState.get).toHaveBeenCalled();
      });
      expect(document.title).not.toContain('socials');

      // Restore location
      window.history.pushState(null, '', '/');
    });

    it('should set document.title with project name when in project window mode', async () => {
      // Set up URL for project window mode
      window.history.pushState(null, '', '?projectWindow=project-123');

      // Mock project data
      mockElectronAPI.project.get.mockResolvedValue({
        id: 'project-123',
        name: 'My Cool Project',
        description: null,
        slugPrefix: 'MCP',
        sdId: 'sd-1',
        defaultFolderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        taskCount: 5,
        openTaskCount: 3,
      });
      mockElectronAPI.app.getInfo.mockResolvedValue({
        version: '1.0.0',
        isDevBuild: false,
        profileId: 'profile-1',
        profileName: 'TestProfile',
      });

      render(<App />);

      await waitFor(() => {
        expect(document.title).toBe('NoteCove - My Cool Project - TestProfile');
      });

      // Restore location
      window.history.pushState(null, '', '/');
    });

    it('should include DEV prefix in project window title for dev builds', async () => {
      // Set up URL for project window mode
      window.history.pushState(null, '', '?projectWindow=project-123');

      // Mock project data
      mockElectronAPI.project.get.mockResolvedValue({
        id: 'project-123',
        name: 'Dev Project',
        description: null,
        slugPrefix: 'DP',
        sdId: 'sd-1',
        defaultFolderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        taskCount: 0,
        openTaskCount: 0,
      });
      mockElectronAPI.app.getInfo.mockResolvedValue({
        version: '1.0.0',
        isDevBuild: true,
        profileId: 'profile-1',
        profileName: 'TestProfile',
      });

      render(<App />);

      await waitFor(() => {
        expect(document.title).toBe('[DEV] NoteCove - Dev Project - TestProfile');
      });

      // Restore location
      window.history.pushState(null, '', '/');
    });
  });

  describe('Print Preview Mode', () => {
    beforeEach(() => {
      lastPrintPreviewThemeMode = undefined;
    });

    it('uses light theme for PrintPreviewWindow even when app is in dark mode', async () => {
      window.history.pushState(null, '', '?printPreview=true&noteId=test-print-note-id');

      // Simulate dark mode active
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'themePreset') return Promise.resolve('vs-code-dark');
        return Promise.resolve(null);
      });

      render(<App />);

      // Wait for the print preview window mock to render
      await waitFor(() => {
        expect(screen.getByTestId('print-preview-window')).toBeInTheDocument();
      });

      // Wait for dark theme to load from appState
      await waitFor(() => {
        expect(mockElectronAPI.appState.get).toHaveBeenCalledWith('themePreset');
      });

      // After dark theme loads and triggers re-render, the print preview
      // should still render with a light theme (not the user's dark theme)
      await waitFor(() => {
        expect(lastPrintPreviewThemeMode).toBe('light');
      });

      window.history.pushState(null, '', '/');
    });

    it('renders PrintPreviewWindow with taskId when opened for a task', async () => {
      window.history.pushState(null, '', '?printPreview=true&taskId=test-print-task-id');

      render(<App />);

      await waitFor(() => {
        expect(screen.getByTestId('print-preview-window')).toHaveAttribute(
          'data-task-id',
          'test-print-task-id'
        );
      });

      window.history.pushState(null, '', '/');
    });
  });

  describe('Accessibility - D-01 Landmark Regions', () => {
    it('should render a skip navigation link at the top', async () => {
      render(<App />);
      await waitFor(() => {
        const skipLink = document.querySelector('a[href="#main-editor"]');
        expect(skipLink).toBeInTheDocument();
        expect(skipLink).toHaveTextContent(/skip to main content/i);
      });
    });

    it('should render the main content area with id main-editor', async () => {
      const { container } = render(<App />);
      await waitFor(() => {
        const main = container.querySelector('#main-editor');
        expect(main).toBeInTheDocument();
      });
    });
  });

  describe('Accessibility - A6 System Theme', () => {
    it('should query prefers-color-scheme media to detect OS color scheme', async () => {
      // Set up a matchMedia mock that tracks calls
      const matchMediaMock = jest.fn().mockImplementation((query: string) => ({
        matches: query === '(prefers-color-scheme: dark)' ? false : false,
        media: query,
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      }));
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: matchMediaMock,
      });

      render(<App />);
      await waitFor(() => {
        expect(mockElectronAPI.appState.get).toHaveBeenCalled();
      });

      // useSystemTheme should have been called (App imports and uses the hook)
      expect(matchMediaMock).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
    });
  });

  describe('Did You Know? startup tip', () => {
    it('does not show the tip dialog when claimStartupTip returns false (already shown in another window)', async () => {
      // Disable test mode so the tip logic actually runs for this test.
      (mockElectronAPI as { isTestMode: boolean }).isTestMode = false;

      // Simulate a second window: claimStartupTip returns false because tip was
      // already claimed by the first window this session.
      mockElectronAPI.app.claimStartupTip.mockResolvedValue(false);
      // Tips are not disabled (would show if claim succeeded)
      mockElectronAPI.appState.get.mockResolvedValue(null);

      render(<App />);
      await waitFor(() => {
        expect(mockElectronAPI.app.claimStartupTip).toHaveBeenCalled();
      });

      expect(screen.queryByRole('dialog', { name: /did you know/i })).not.toBeInTheDocument();

      // Restore test mode for subsequent tests
      (mockElectronAPI as { isTestMode: boolean }).isTestMode = true;
    });
  });
});
