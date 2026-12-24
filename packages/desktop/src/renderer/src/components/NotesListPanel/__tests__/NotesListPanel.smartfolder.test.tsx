/**
 * NotesListPanel - Smart Folder Mode Tests
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

const noop = () => {};

// Mock all heavy dependencies
jest.mock('../../FolderPickerDialog', () => ({
  FolderPickerDialog: () => null,
}));
jest.mock('../../ExportProgressDialog/ExportProgressDialog', () => ({
  ExportProgressDialog: () => null,
}));
jest.mock('../../CreateTaskDialog', () => ({
  CreateTaskDialog: () => null,
}));
jest.mock('../NotesListPanelDialogs', () => ({
  DeleteNoteDialog: () => null,
  DeleteTaskDialog: () => null,
  PermanentDeleteDialog: () => null,
}));
jest.mock('../NotesListPanelContextMenus', () => ({
  NoteContextMenu: () => null,
  TaskContextMenu: () => null,
}));
jest.mock('../../../contexts/StorageDirectoryContext', () => ({
  useStorageDirectories: () => ({
    getSdName: jest.fn(),
    getAllFolders: jest.fn().mockReturnValue([]),
    refresh: jest.fn().mockResolvedValue(undefined),
  }),
}));

// Mock useSmartFolderResults
const mockUseSmartFolderResults = jest.fn();
jest.mock('../../../hooks/useSmartFolderResults', () => ({
  useSmartFolderResults: (...args: unknown[]) => mockUseSmartFolderResults(...args),
}));

// Mock window state
jest.mock('../../../hooks/useWindowState', () => ({
  useWindowState: () => ({
    reportVisibleNotes: jest.fn(),
    reportVisibleTasks: jest.fn(),
  }),
}));

// Import after mocks
import { NotesListPanel } from '../NotesListPanel';

// Full mock electronAPI
const mockElectronAPI = {
  note: {
    load: jest.fn(),
    unload: jest.fn(),
    applyUpdate: jest.fn(),
    create: jest.fn().mockResolvedValue('new-note-id'),
    delete: jest.fn(),
    restore: jest.fn(),
    permanentDelete: jest.fn(),
    duplicate: jest.fn(),
    move: jest.fn(),
    getMetadata: jest.fn(),
    list: jest.fn().mockResolvedValue([]),
    onUpdated: jest.fn().mockReturnValue(noop),
    onMetadataUpdated: jest.fn().mockReturnValue(noop),
    onDeleted: jest.fn().mockReturnValue(noop),
    onRestored: jest.fn().mockReturnValue(noop),
    onPermanentDeleted: jest.fn().mockReturnValue(noop),
    onCreated: jest.fn().mockReturnValue(noop),
    onExternalUpdate: jest.fn().mockReturnValue(noop),
    onTitleUpdated: jest.fn().mockReturnValue(noop),
    onPinned: jest.fn().mockReturnValue(noop),
    onMoved: jest.fn().mockReturnValue(noop),
    onModifiedUpdated: jest.fn().mockReturnValue(noop),
    updateTitle: jest.fn(),
    togglePin: jest.fn(),
    searchUnified: jest.fn().mockResolvedValue([]),
    createSnapshot: jest.fn(),
    getInfo: jest.fn().mockResolvedValue(null),
    reloadFromCRDTLogs: jest.fn(),
  },
  folder: {
    list: jest.fn().mockResolvedValue([]),
    get: jest.fn().mockResolvedValue(null),
    create: jest.fn(),
    delete: jest.fn(),
    onUpdated: jest.fn().mockReturnValue(noop),
    onSelected: jest.fn().mockReturnValue(noop),
  },
  sd: {
    list: jest.fn().mockResolvedValue([]),
    create: jest.fn(),
    setActive: jest.fn(),
    getActive: jest.fn().mockResolvedValue('sd-1'),
    onUpdated: jest.fn().mockReturnValue(noop),
    onOpenSettings: jest.fn().mockReturnValue(noop),
    onInitProgress: jest.fn().mockReturnValue(noop),
    onInitComplete: jest.fn().mockReturnValue(noop),
    onInitError: jest.fn().mockReturnValue(noop),
  },
  appState: {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
  },
  menu: {
    onNewNote: jest.fn().mockReturnValue(noop),
    onNewFolder: jest.fn().mockReturnValue(noop),
    onFind: jest.fn().mockReturnValue(noop),
    onFindInNote: jest.fn().mockReturnValue(noop),
    onToggleDarkMode: jest.fn().mockReturnValue(noop),
    onToggleFolderPanel: jest.fn().mockReturnValue(noop),
    onToggleTagsPanel: jest.fn().mockReturnValue(noop),
    onToggleNotesListPanel: jest.fn().mockReturnValue(noop),
    onToggleOutline: jest.fn().mockReturnValue(noop),
    onCreateSnapshot: jest.fn().mockReturnValue(noop),
    onNoteInfo: jest.fn().mockReturnValue(noop),
    onItemInfo: jest.fn().mockReturnValue(noop),
    onViewHistory: jest.fn().mockReturnValue(noop),
    onViewBacklinks: jest.fn().mockReturnValue(noop),
    onExportSelectedNotes: jest.fn().mockReturnValue(noop),
    onExportAllNotes: jest.fn().mockReturnValue(noop),
    onExportNoteDocx: jest.fn().mockReturnValue(noop),
    onExportSelectedNotesDocx: jest.fn().mockReturnValue(noop),
    onReloadFromCRDTLogs: jest.fn().mockReturnValue(noop),
    onReindexNotes: jest.fn().mockReturnValue(noop),
    onStorageInspector: jest.fn().mockReturnValue(noop),
    onImportMarkdown: jest.fn().mockReturnValue(noop),
    onFeatureFlags: jest.fn().mockReturnValue(noop),
    onPrint: jest.fn().mockReturnValue(noop),
    onCliInstall: jest.fn().mockReturnValue(noop),
    onCliUninstall: jest.fn().mockReturnValue(noop),
    onCliStatus: jest.fn().mockReturnValue(noop),
    onCliReinstall: jest.fn().mockReturnValue(noop),
    onInstallCliOnRemoteHost: jest.fn().mockReturnValue(noop),
    onInstallHeadlessOnRemoteHost: jest.fn().mockReturnValue(noop),
    onManageRemoteInstalls: jest.fn().mockReturnValue(noop),
  },
  sync: {
    onProgress: jest.fn().mockReturnValue(noop),
    getStatus: jest.fn().mockResolvedValue({ pendingCount: 0, perSd: [], isSyncing: false }),
    onStatusChanged: jest.fn().mockReturnValue(noop),
    getActiveSyncs: jest.fn().mockResolvedValue([]),
    onActiveSyncsChanged: jest.fn().mockReturnValue(noop),
  },
  task: {
    list: jest.fn().mockResolvedValue([]),
    create: jest.fn(),
    togglePin: jest.fn(),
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
  },
  tag: {
    getAll: jest.fn().mockResolvedValue([]),
  },
  smartFolder: {
    list: jest.fn().mockResolvedValue([]),
    get: jest.fn().mockResolvedValue(null),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    query: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    updatePosition: jest.fn(),
    duplicate: jest.fn(),
    onUpdated: jest.fn().mockReturnValue(noop),
  },
  export: {
    selectDirectory: jest.fn().mockResolvedValue(null),
    writeFile: jest.fn(),
    createDirectory: jest.fn(),
    getNotesForExport: jest.fn().mockResolvedValue([]),
    showCompletionMessage: jest.fn(),
    noteToDocx: jest.fn().mockResolvedValue(null),
    notesToDocx: jest.fn().mockResolvedValue(null),
  },
  shutdown: {
    onProgress: jest.fn().mockReturnValue(noop),
    onComplete: jest.fn().mockReturnValue(noop),
  },
  tools: {
    onReindexProgress: jest.fn().mockReturnValue(noop),
    onReindexComplete: jest.fn().mockReturnValue(noop),
    onReindexError: jest.fn().mockReturnValue(noop),
    reindexNotes: jest.fn(),
  },
  featureFlags: {
    get: jest.fn().mockResolvedValue(false),
    getAll: jest.fn().mockResolvedValue([]),
    onChange: jest.fn().mockReturnValue(noop),
  },
  user: {
    getCurrentProfile: jest.fn().mockResolvedValue(null),
    onProfileChanged: jest.fn().mockReturnValue(noop),
  },
  windowState: {
    reportCurrentNote: jest.fn(),
    reportCurrentTask: jest.fn(),
    reportEditorState: jest.fn(),
    reportPanelLayout: jest.fn(),
    getSavedState: jest.fn().mockResolvedValue(null),
    reportVisibleNotes: jest.fn(),
    reportVisibleTasks: jest.fn(),
  },
  comment: {
    getThreads: jest.fn().mockResolvedValue([]),
    onThreadAdded: jest.fn().mockReturnValue(noop),
    onThreadUpdated: jest.fn().mockReturnValue(noop),
    onThreadDeleted: jest.fn().mockReturnValue(noop),
    onReplyAdded: jest.fn().mockReturnValue(noop),
    onReplyUpdated: jest.fn().mockReturnValue(noop),
    onReplyDeleted: jest.fn().mockReturnValue(noop),
    onReactionAdded: jest.fn().mockReturnValue(noop),
    onReactionRemoved: jest.fn().mockReturnValue(noop),
  },
  cliAuth: {
    onAuthRequest: jest.fn().mockReturnValue(noop),
    respondToAuth: jest.fn(),
  },
};

Object.defineProperty(window, 'electronAPI', {
  value: mockElectronAPI,
  writable: true,
});

// Valid UUIDs for tests (TaskCard requires valid EntityId format for slug formatting)
const TASK_UUID_1 = '00000000-0000-4000-8000-000000000001';
const NOTE_UUID_1 = '00000000-0000-4000-8000-000000000011';

const defaultProps = {
  selectedNoteId: null as string | null,
  onNoteSelect: jest.fn(),
  activeSdId: 'sd-1',
  selectedFolderId: 'smart-folder:sf-1',
};

describe('NotesListPanel - Smart Folder Mode', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseSmartFolderResults.mockReturnValue({
      items: [],
      smartFolder: null,
      loading: false,
      error: null,
    });
  });

  it('shows item count in header using NotesListPanelHeader', () => {
    mockUseSmartFolderResults.mockReturnValue({
      items: [
        { item_type: 'note', id: NOTE_UUID_1, title: 'Note 1', sd_id: 'sd-1' },
        {
          item_type: 'task',
          id: TASK_UUID_1,
          title: 'Task 1',
          sd_id: 'sd-1',
          project_id: 'p-1',
          state_id: 's-1',
          state_name: 'Open',
          state_color: '#00ff00',
          priority: 3,
          project_slug_prefix: 'TST',
        },
      ],
      smartFolder: {
        id: 'sf-1',
        sdId: 'sd-1',
        name: 'My Folder',
        icon: 'filter',
        filterJson: '{}',
        sortJson: '{}',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
      },
      loading: false,
      error: null,
    });

    render(<NotesListPanel {...defaultProps} />);
    // Smart folder header shows "N items" format
    expect(screen.getByText('2 items')).toBeInTheDocument();
  });

  it('shows empty state when no items match', () => {
    mockUseSmartFolderResults.mockReturnValue({
      items: [],
      smartFolder: {
        id: 'sf-1',
        sdId: 'sd-1',
        name: 'Empty Folder',
        icon: 'filter',
        filterJson: '{}',
        sortJson: '{}',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
      },
      loading: false,
      error: null,
    });

    render(<NotesListPanel {...defaultProps} />);
    expect(screen.getByText(/No items match this smart folder/)).toBeInTheDocument();
  });

  it('shows loading state', () => {
    mockUseSmartFolderResults.mockReturnValue({
      items: [],
      smartFolder: null,
      loading: true,
      error: null,
    });

    render(<NotesListPanel {...defaultProps} />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
  });

  it('renders smart folder result items', () => {
    mockUseSmartFolderResults.mockReturnValue({
      items: [
        {
          item_type: 'note',
          id: 'n-1',
          title: 'My Note',
          sd_id: 'sd-1',
          created: Date.now(),
          modified: Date.now(),
        },
      ],
      smartFolder: {
        id: 'sf-1',
        sdId: 'sd-1',
        name: 'Test Folder',
        icon: 'filter',
        filterJson: '{}',
        sortJson: '{}',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
      },
      loading: false,
      error: null,
    });

    render(<NotesListPanel {...defaultProps} />);
    expect(screen.getByText('My Note')).toBeInTheDocument();
  });

  it('does not show create note/task buttons for smart folders', () => {
    mockUseSmartFolderResults.mockReturnValue({
      items: [],
      smartFolder: {
        id: 'sf-1',
        sdId: 'sd-1',
        name: 'Test',
        icon: 'filter',
        filterJson: '{}',
        sortJson: '{}',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
      },
      loading: false,
      error: null,
    });

    render(<NotesListPanel {...defaultProps} />);
    // The standard header with create buttons should not be shown
    expect(screen.queryByTitle('Create note')).not.toBeInTheDocument();
  });

  it('calls useSmartFolderResults with extracted ID', () => {
    mockUseSmartFolderResults.mockReturnValue({
      items: [],
      smartFolder: null,
      loading: false,
      error: null,
    });

    render(<NotesListPanel {...defaultProps} selectedFolderId="smart-folder:sf-42" />);
    expect(mockUseSmartFolderResults).toHaveBeenCalledWith('sf-42');
  });

  it('passes null to useSmartFolderResults for non-smart folders', () => {
    mockUseSmartFolderResults.mockReturnValue({
      items: [],
      smartFolder: null,
      loading: false,
      error: null,
    });

    render(<NotesListPanel {...defaultProps} selectedFolderId="folder-123" />);
    expect(mockUseSmartFolderResults).toHaveBeenCalledWith(null);
  });
});
