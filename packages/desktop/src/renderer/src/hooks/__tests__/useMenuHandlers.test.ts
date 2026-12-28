/**
 * useMenuHandlers — focus guard for Tools-menu commands (GH #72)
 *
 * The main process now broadcasts menu:createSnapshot / menu:itemInfo /
 * menu:viewHistory / menu:viewBacklinks to every open window (safeBroadcast
 * in menu.ts) instead of only the OS-focused window, so every mounted
 * instance of this hook's listeners fires on every keypress/click. Each
 * handler must therefore check document.hasFocus() itself and no-op when
 * its own window isn't the focused one, or every open note window would
 * react simultaneously.
 */

import { renderHook } from '@testing-library/react';
import { useMenuHandlers } from '../useMenuHandlers';

type MenuCallback = () => void;

let capturedOnCreateSnapshot: MenuCallback | null = null;
let capturedOnItemInfo: MenuCallback | null = null;
let capturedOnViewHistory: MenuCallback | null = null;
let capturedOnViewBacklinks: MenuCallback | null = null;
let capturedOnNavigateBack: MenuCallback | null = null;
let capturedOnNavigateForward: MenuCallback | null = null;
let capturedOnPrint: MenuCallback | null = null;

const mockCreateSnapshot = jest.fn().mockResolvedValue({ success: true, filename: 'x.json' });
const mockOpenNoteInfo = jest.fn().mockResolvedValue({ success: true });
const mockOpenPrintPreview = jest.fn().mockResolvedValue({ success: true });
const mockOpenPrintPreviewForTask = jest.fn().mockResolvedValue({ success: true });

function makeBaseDeps(): Parameters<typeof useMenuHandlers>[0] {
  return {
    isPooledPendingConfigure: false,
    projectWindowMode: false,
    selectedNoteId: 'note-1',
    selectedNoteSdId: 'sd-1',
    selectedTaskId: null,
    selectedChannelId: null,
    setSettingsOpen: jest.fn(),
    setSettingsInitialTab: jest.fn(),
    setFeatureFlagsOpen: jest.fn(),
    setCliDialogOpen: jest.fn(),
    setCliDialogMode: jest.fn(),
    setRemoteCliInstallDialogOpen: jest.fn(),
    setRemoteHeadlessInstallDialogOpen: jest.fn(),
    setManageRemoteInstallsDialogOpen: jest.fn(),
    setHistoryPanelOpen: jest.fn(),
    searchPanelOpen: false,
    setSearchPanelOpen: jest.fn(),
    setShowLeftSidebar: jest.fn(),
    setShowNotesListPanel: jest.fn(),
    setExportTrigger: jest.fn(),
    setImportDialogOpen: jest.fn(),
    setSelectedNoteId: jest.fn(),
    toggleBacklinksPanel: jest.fn(),
    setQuickSearchOpen: jest.fn(),
    setAdvancedSearchOpen: jest.fn(),
    setAdvancedSearchEditId: jest.fn(),
    setSemanticIndexStatusOpen: jest.fn(),
    setReferenceLibraryOpen: jest.fn(),
    setActivityLogOpen: jest.fn(),
    bibtexEntitled: false,
    canGoBack: false,
    canGoForward: false,
    goBack: jest.fn(),
    goForward: jest.fn(),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  capturedOnCreateSnapshot = null;
  capturedOnItemInfo = null;
  capturedOnViewHistory = null;
  capturedOnViewBacklinks = null;
  capturedOnNavigateBack = null;
  capturedOnNavigateForward = null;
  capturedOnPrint = null;
  jest.spyOn(document, 'hasFocus').mockReturnValue(true);

  const inertOn = (): (() => void) => jest.fn();

  Object.defineProperty(window, 'electronAPI', {
    writable: true,
    configurable: true,
    value: {
      sd: { onOpenSettings: jest.fn(inertOn) },
      menu: {
        onKeyboardShortcuts: jest.fn(inertOn),
        onNewNote: jest.fn(inertOn),
        onNewFolder: jest.fn(inertOn),
        onQuickOpen: jest.fn(inertOn),
        onFind: jest.fn(inertOn),
        onFindInNote: jest.fn(inertOn),
        onToggleFolderPanel: jest.fn(inertOn),
        onToggleNotesListPanel: jest.fn(inertOn),
        onCreateSnapshot: jest.fn((cb: MenuCallback) => {
          capturedOnCreateSnapshot = cb;
          return jest.fn();
        }),
        onItemInfo: jest.fn((cb: MenuCallback) => {
          capturedOnItemInfo = cb;
          return jest.fn();
        }),
        onViewHistory: jest.fn((cb: MenuCallback) => {
          capturedOnViewHistory = cb;
          return jest.fn();
        }),
        onViewBacklinks: jest.fn((cb: MenuCallback) => {
          capturedOnViewBacklinks = cb;
          return jest.fn();
        }),
        onExportSelectedNotes: jest.fn(inertOn),
        onExportAllNotes: jest.fn(inertOn),
        onExportNoteDocx: jest.fn(inertOn),
        onExportSelectedNotesDocx: jest.fn(inertOn),
        onImportMarkdown: jest.fn(inertOn),
        onReloadFromCRDTLogs: jest.fn(inertOn),
        onReindexNotes: jest.fn(inertOn),
        onRepairFolderTree: jest.fn(inertOn),
        onFeatureFlags: jest.fn(inertOn),
        onAdvancedSearch: jest.fn(inertOn),
        onSemanticIndexStatus: jest.fn(inertOn),
        onViewActivityLog: jest.fn(inertOn),
        onNavigateBack: jest.fn((cb: MenuCallback) => {
          capturedOnNavigateBack = cb;
          return jest.fn();
        }),
        onNavigateForward: jest.fn((cb: MenuCallback) => {
          capturedOnNavigateForward = cb;
          return jest.fn();
        }),
        onCliInstall: jest.fn(inertOn),
        onCliUninstall: jest.fn(inertOn),
        onCliStatus: jest.fn(inertOn),
        onCliReinstall: jest.fn(inertOn),
        onInstallCliOnRemoteHost: jest.fn(inertOn),
        onInstallHeadlessOnRemoteHost: jest.fn(inertOn),
        onManageRemoteInstalls: jest.fn(inertOn),
        onPrint: jest.fn((cb: MenuCallback) => {
          capturedOnPrint = cb;
          return jest.fn();
        }),
        onPresent: jest.fn(inertOn),
      },
      note: {
        createSnapshot: mockCreateSnapshot,
        reloadFromCRDTLogs: jest.fn().mockResolvedValue({ success: true }),
      },
      window: {
        openNoteInfo: mockOpenNoteInfo,
        openPrintPreview: mockOpenPrintPreview,
        openPrintPreviewForTask: mockOpenPrintPreviewForTask,
        openPresentation: jest.fn().mockResolvedValue({ success: true }),
      },
      export: {
        noteToDocx: jest.fn().mockResolvedValue({ success: true }),
      },
    },
  });
});

afterEach(() => {
  jest.spyOn(document, 'hasFocus').mockReturnValue(true);
});

describe('useMenuHandlers — Tools menu focus guard (GH #72)', () => {
  it('Create Snapshot: acts when the window is focused', () => {
    renderHook(() => useMenuHandlers(makeBaseDeps()));
    expect(capturedOnCreateSnapshot).not.toBeNull();

    capturedOnCreateSnapshot?.();

    expect(mockCreateSnapshot).toHaveBeenCalledWith('note-1');
  });

  it('Create Snapshot: no-ops when the window is not focused', () => {
    jest.spyOn(document, 'hasFocus').mockReturnValue(false);
    renderHook(() => useMenuHandlers(makeBaseDeps()));
    expect(capturedOnCreateSnapshot).not.toBeNull();

    capturedOnCreateSnapshot?.();

    expect(mockCreateSnapshot).not.toHaveBeenCalled();
  });

  it('Item Info: acts when the window is focused', () => {
    renderHook(() => useMenuHandlers(makeBaseDeps()));
    expect(capturedOnItemInfo).not.toBeNull();

    capturedOnItemInfo?.();

    expect(mockOpenNoteInfo).toHaveBeenCalledWith('note-1');
  });

  it('Item Info: no-ops when the window is not focused', () => {
    jest.spyOn(document, 'hasFocus').mockReturnValue(false);
    renderHook(() => useMenuHandlers(makeBaseDeps()));
    expect(capturedOnItemInfo).not.toBeNull();

    capturedOnItemInfo?.();

    expect(mockOpenNoteInfo).not.toHaveBeenCalled();
  });

  it('View History: acts when the window is focused', () => {
    const deps = makeBaseDeps();
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnViewHistory).not.toBeNull();

    capturedOnViewHistory?.();

    expect(deps.setHistoryPanelOpen).toHaveBeenCalledWith(true);
  });

  it('View History: no-ops when the window is not focused', () => {
    jest.spyOn(document, 'hasFocus').mockReturnValue(false);
    const deps = makeBaseDeps();
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnViewHistory).not.toBeNull();

    capturedOnViewHistory?.();

    expect(deps.setHistoryPanelOpen).not.toHaveBeenCalled();
  });

  it('View History: acts when only a chat channel is selected (gh#131 bug fix: Tools > View History drives channel history, not a per-channel button)', () => {
    const deps = makeBaseDeps();
    deps.selectedNoteId = null;
    deps.selectedTaskId = null;
    deps.selectedChannelId = 'channel-1';
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnViewHistory).not.toBeNull();

    capturedOnViewHistory?.();

    expect(deps.setHistoryPanelOpen).toHaveBeenCalledWith(true);
  });

  it('View History: no-ops when no note, task, or channel is selected', () => {
    const deps = makeBaseDeps();
    deps.selectedNoteId = null;
    deps.selectedTaskId = null;
    deps.selectedChannelId = null;
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnViewHistory).not.toBeNull();

    capturedOnViewHistory?.();

    expect(deps.setHistoryPanelOpen).not.toHaveBeenCalled();
  });

  it('View Backlinks: acts when the window is focused', () => {
    const deps = makeBaseDeps();
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnViewBacklinks).not.toBeNull();

    capturedOnViewBacklinks?.();

    expect(deps.toggleBacklinksPanel).toHaveBeenCalled();
  });

  it('View Backlinks: no-ops when the window is not focused', () => {
    jest.spyOn(document, 'hasFocus').mockReturnValue(false);
    const deps = makeBaseDeps();
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnViewBacklinks).not.toBeNull();

    capturedOnViewBacklinks?.();

    expect(deps.toggleBacklinksPanel).not.toHaveBeenCalled();
  });

  it('Navigate Back: acts when the window is focused and canGoBack is true', () => {
    const deps = makeBaseDeps();
    deps.canGoBack = true;
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnNavigateBack).not.toBeNull();

    capturedOnNavigateBack?.();

    expect(deps.goBack).toHaveBeenCalled();
  });

  it('Navigate Back: no-ops when the window is not focused', () => {
    jest.spyOn(document, 'hasFocus').mockReturnValue(false);
    const deps = makeBaseDeps();
    deps.canGoBack = true;
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnNavigateBack).not.toBeNull();

    capturedOnNavigateBack?.();

    expect(deps.goBack).not.toHaveBeenCalled();
  });

  it('Navigate Forward: acts when the window is focused and canGoForward is true', () => {
    const deps = makeBaseDeps();
    deps.canGoForward = true;
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnNavigateForward).not.toBeNull();

    capturedOnNavigateForward?.();

    expect(deps.goForward).toHaveBeenCalled();
  });

  it('Navigate Forward: no-ops when the window is not focused', () => {
    jest.spyOn(document, 'hasFocus').mockReturnValue(false);
    const deps = makeBaseDeps();
    deps.canGoForward = true;
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnNavigateForward).not.toBeNull();

    capturedOnNavigateForward?.();

    expect(deps.goForward).not.toHaveBeenCalled();
  });

  it('a pooled, not-yet-configured window ignores Tools-menu commands even while focused', () => {
    // GH #72: hidden WindowPool windows report document.hasFocus() === true
    // (show: false windows never lose OS focus), so isPooledPendingConfigure
    // must suppress these handlers independently of the focus guard.
    const deps = makeBaseDeps();
    deps.isPooledPendingConfigure = true;
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnCreateSnapshot).not.toBeNull();
    expect(capturedOnItemInfo).not.toBeNull();
    expect(capturedOnViewHistory).not.toBeNull();
    expect(capturedOnViewBacklinks).not.toBeNull();

    capturedOnCreateSnapshot?.();
    capturedOnItemInfo?.();
    capturedOnViewHistory?.();
    capturedOnViewBacklinks?.();

    expect(mockCreateSnapshot).not.toHaveBeenCalled();
    expect(mockOpenNoteInfo).not.toHaveBeenCalled();
    expect(deps.setHistoryPanelOpen).not.toHaveBeenCalled();
    expect(deps.toggleBacklinksPanel).not.toHaveBeenCalled();
  });
});

describe('useMenuHandlers — Print (gh#104)', () => {
  it('Print: opens note print preview when a note is selected', () => {
    const deps = makeBaseDeps();
    deps.selectedNoteId = 'note-1';
    deps.selectedTaskId = null;
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnPrint).not.toBeNull();

    capturedOnPrint?.();

    expect(mockOpenPrintPreview).toHaveBeenCalledWith('note-1');
    expect(mockOpenPrintPreviewForTask).not.toHaveBeenCalled();
  });

  it('Print: opens task print preview when a task is selected', () => {
    const deps = makeBaseDeps();
    deps.selectedNoteId = null;
    deps.selectedTaskId = 'task-1';
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnPrint).not.toBeNull();

    capturedOnPrint?.();

    expect(mockOpenPrintPreviewForTask).toHaveBeenCalledWith('task-1');
    expect(mockOpenPrintPreview).not.toHaveBeenCalled();
  });

  it('Print: does nothing when neither a note nor a task is selected', () => {
    const deps = makeBaseDeps();
    deps.selectedNoteId = null;
    deps.selectedTaskId = null;
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnPrint).not.toBeNull();

    capturedOnPrint?.();

    expect(mockOpenPrintPreview).not.toHaveBeenCalled();
    expect(mockOpenPrintPreviewForTask).not.toHaveBeenCalled();
  });

  // Regression test for gh#104: ProjectWindow registers its own focus-guarded
  // menu:print listener, so this hook's listener must no-op in projectWindowMode —
  // otherwise both listeners would fire for the same broadcast in the same window,
  // opening two print-preview windows for one Cmd+P.
  it('Print: does nothing when projectWindowMode is true, even with a task selected', () => {
    const deps = makeBaseDeps();
    deps.projectWindowMode = true;
    deps.selectedNoteId = null;
    deps.selectedTaskId = 'task-1';
    renderHook(() => useMenuHandlers(deps));
    expect(capturedOnPrint).not.toBeNull();

    capturedOnPrint?.();

    expect(mockOpenPrintPreview).not.toHaveBeenCalled();
    expect(mockOpenPrintPreviewForTask).not.toHaveBeenCalled();
  });
});
