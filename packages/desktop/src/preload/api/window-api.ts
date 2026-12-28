/**
 * Window and Menu API: window, windowState, menu, shutdown
 */

import { ipcRenderer } from 'electron';
import { MENU_CHANNELS } from '@notecove/shared';
import { createWindowConfigureBuffer } from '../window-configure-buffer';

/** Panel layout state for per-window panel configuration */
interface PanelLayout {
  /** Main layout panel sizes: [leftSidebar%, notesListAndEditor%] */
  panelSizes?: number[];
  /** Left sidebar panel sizes: [folderPanel%, tagsPanel%] */
  leftSidebarSizes?: number[];
  /** Whether the folder panel is visible */
  showFolderPanel?: boolean;
  /** Whether the tags panel is visible */
  showTagPanel?: boolean;
}

export const windowStateApi = {
  /**
   * Report the current note being viewed in this window.
   * Called when user navigates to a new note.
   */
  reportCurrentNote: (windowId: string, noteId: string, sdId?: string): Promise<void> =>
    ipcRenderer.invoke('windowState:reportCurrentNote', windowId, noteId, sdId) as Promise<void>,

  /**
   * Report the current task being viewed in this window.
   * Called when user selects a task. Clears any previous noteId (mutually exclusive).
   */
  reportCurrentTask: (windowId: string, taskId: string, sdId?: string): Promise<void> =>
    ipcRenderer.invoke('windowState:reportCurrentTask', windowId, taskId, sdId) as Promise<void>,

  /**
   * Report the current editor state (scroll/cursor position).
   * Called periodically (debounced) and on beforeunload.
   */
  reportEditorState: (
    windowId: string,
    editorState: { scrollTop: number; cursorPosition: number }
  ): Promise<void> =>
    ipcRenderer.invoke('windowState:reportEditorState', windowId, editorState) as Promise<void>,

  /**
   * Report the current panel layout (sizes and visibility).
   * Called when panel sizes change or panels are toggled.
   */
  reportPanelLayout: (windowId: string, panelLayout: PanelLayout): Promise<void> =>
    ipcRenderer.invoke('windowState:reportPanelLayout', windowId, panelLayout) as Promise<void>,

  /**
   * Get the saved window state for this window (used for restoration).
   * Returns the saved state including editor scroll/cursor position and panel layout.
   */
  getSavedState: (
    windowId: string
  ): Promise<{
    noteId?: string;
    sdId?: string;
    editorState?: { scrollTop: number; cursorPosition: number };
    panelLayout?: PanelLayout;
  } | null> =>
    ipcRenderer.invoke('windowState:getSavedState', windowId) as Promise<{
      noteId?: string;
      sdId?: string;
      editorState?: { scrollTop: number; cursorPosition: number };
      panelLayout?: PanelLayout;
    } | null>,

  /**
   * Report the notes currently visible in the notes list.
   * Called when the notes list changes (filtering, scrolling, new notes loaded).
   */
  reportVisibleNotes: (
    windowId: string,
    notes: { noteId: string; sdId: string }[]
  ): Promise<void> =>
    ipcRenderer.invoke('windowState:reportVisibleNotes', windowId, notes) as Promise<void>,

  /**
   * Report the tasks currently visible in kanban board or task list.
   * Called when the visible tasks change (board view, filtering, new tasks loaded).
   */
  reportVisibleTasks: (
    windowId: string,
    tasks: { taskId: string; sdId: string }[]
  ): Promise<void> =>
    ipcRenderer.invoke('windowState:reportVisibleTasks', windowId, tasks) as Promise<void>,
};

/**
 * Configuration payload sent from main → renderer when a pool window is claimed.
 * Mirrors the URL params previously used to configure window type.
 */
export interface WindowConfig {
  windowId?: string;
  noteId?: string;
  headingId?: string;
  taskId?: string;
  folderId?: string;
  minimal?: boolean;
  syncStatus?: boolean;
  noteInfo?: boolean;
  targetNoteId?: string;
  storageInspector?: boolean;
  sdId?: string;
  sdPath?: string;
  sdName?: string;
  sdPicker?: boolean;
  attachmentsBrowser?: boolean;
  about?: boolean;
  printPreview?: boolean;
  /** Project ID for project windows */
  projectWindow?: string;
  /** Presentation mode — noteId contains the note to present */
  presentation?: boolean;
  /** Speaker notes window — noteId contains the note whose speaker notes to display */
  speakerNotes?: boolean;
  /** Nearby sync window — standalone peer-to-peer sync panel */
  nearbySync?: boolean;
}

// Create the buffer at preload load time so it captures window:configure
// events that arrive before React mounts and registers a callback.
const windowConfigureBuffer = createWindowConfigureBuffer(ipcRenderer);

/** Windows that can be switched to (Window menu / Switch Window dialog) */
export const windowsApi = {
  list: (): Promise<
    {
      id: number;
      title: string;
      kind: 'main' | 'note' | 'project' | 'attachments';
      focused: boolean;
    }[]
  > => ipcRenderer.invoke('windows:list') as Promise<never>,
  raise: (id: number): Promise<boolean> =>
    ipcRenderer.invoke('windows:raise', id) as Promise<boolean>,
};

export const windowApi = {
  /**
   * Listen for window configuration sent from main when this pool window is claimed.
   * The renderer uses this to switch from idle state to the correct window type.
   *
   * Uses a preload-level buffer so that window:configure events that arrive
   * before React's useEffect runs are captured and delivered on first call.
   */
  onWindowConfigure: windowConfigureBuffer.onWindowConfigure,

  /**
   * Open a Note Info window for the specified note.
   * Creates a new window that displays detailed information about the note.
   */
  openNoteInfo: (noteId: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('window:openNoteInfo', noteId) as Promise<{
      success: boolean;
      error?: string;
    }>,
  /**
   * Open a Storage Inspector window for the specified storage directory.
   * Creates a new window that displays storage directory contents and allows inspection.
   */
  openStorageInspector: (
    sdId: string,
    sdPath: string,
    sdName: string
  ): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('window:openStorageInspector', sdId, sdPath, sdName) as Promise<{
      success: boolean;
      error?: string;
    }>,
  /**
   * Open a Print Preview window for the specified note.
   * Creates a new window that displays a print-ready view of the note.
   */
  openPrintPreview: (noteId: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('window:openPrintPreview', noteId) as Promise<{
      success: boolean;
      error?: string;
    }>,
  /**
   * Open a Print Preview window for the specified task.
   * Creates a new window that displays a print-ready view of the task.
   */
  openPrintPreviewForTask: (taskId: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('window:openPrintPreviewForTask', taskId) as Promise<{
      success: boolean;
      error?: string;
    }>,
  /**
   * Open a Presentation Mode window for the specified note.
   * Creates a new fullscreen window that renders the note as slides.
   */
  openPresentation: (noteId: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('window:openPresentation', noteId) as Promise<{
      success: boolean;
      error?: string;
    }>,
  /**
   * Open a Speaker Notes window for a presentation.
   * Displays speaker notes for the current slide, synced via IPC.
   */
  openSpeakerNotes: (noteId: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('window:openSpeakerNotes', noteId) as Promise<{
      success: boolean;
      error?: string;
    }>,
  /**
   * Notify main that the current slide has changed.
   * Main broadcasts `presentation:slideChanged` to all windows (for speaker notes sync).
   */
  presentationSlideChanged: (noteId: string, slideIndex: number): Promise<void> =>
    ipcRenderer.invoke('window:presentationSlideChanged', noteId, slideIndex) as Promise<void>,
  /**
   * Get the current slide index for an active presentation.
   * Called by the speaker notes window on mount to avoid race conditions.
   */
  getPresentationCurrentSlide: (noteId: string): Promise<number> =>
    ipcRenderer.invoke('window:getPresentationCurrentSlide', noteId) as Promise<number>,
  /**
   * Listen for slide change events broadcast from main.
   * Used by the speaker notes window to track the current slide.
   */
  onPresentationSlideChanged: (
    callback: (noteId: string, slideIndex: number) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      noteId: string,
      slideIndex: number
    ): void => {
      callback(noteId, slideIndex);
    };
    ipcRenderer.on('presentation:slideChanged', listener);
    return () => {
      ipcRenderer.removeListener('presentation:slideChanged', listener);
    };
  },
  /**
   * Open a JSON Viewer window to display editor JSON content.
   * Creates a new window that displays the JSON in a scrollable, copyable format.
   */
  openJSONViewer: (
    json: unknown,
    noteTitle: string
  ): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('window:openJSONViewer', json, noteTitle) as Promise<{
      success: boolean;
      error?: string;
    }>,
  /**
   * Open a minimal new window for the specified note.
   * The new window shows only the note editor (no folder panel or note list).
   */
  openNoteInNewWindow: (noteId: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('window:openNoteInNewWindow', noteId) as Promise<{
      success: boolean;
      error?: string;
    }>,
  /**
   * Open a minimal new window for the specified task.
   * The new window shows only the task editor (no folder panel or task list).
   */
  openTaskInNewWindow: (taskId: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('window:openTaskInNewWindow', taskId) as Promise<{
      success: boolean;
      error?: string;
    }>,
  /**
   * Open a new tab (macOS only). Creates a new full main window and groups it
   * as a native tab alongside the calling window.
   */
  newTab: (): Promise<void> => ipcRenderer.invoke('window:newTab') as Promise<void>,
  /**
   * Open a note in a new tab (macOS). Creates a full main window pre-navigated
   * to the note and groups it as a native tab alongside the calling window.
   * Pass `minimal = true` for the minimal layout (editor only) instead.
   */
  openNoteInNewTab: (
    noteId: string,
    minimal?: boolean
  ): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('window:openNoteInNewTab', noteId, minimal) as Promise<{
      success: boolean;
      error?: string;
    }>,
  /**
   * Open a task in a new tab (macOS). Creates a full main window pre-navigated
   * to the task and groups it as a native tab alongside the calling window.
   * Pass `minimal = true` for the minimal layout (editor only) instead.
   */
  openTaskInNewTab: (
    taskId: string,
    minimal?: boolean
  ): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('window:openTaskInNewTab', taskId, minimal) as Promise<{
      success: boolean;
      error?: string;
    }>,
};

export const menuApi = {
  onNewNote: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:new-note', listener);
    return () => {
      ipcRenderer.removeListener('menu:new-note', listener);
    };
  },
  onNewFolder: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:new-folder', listener);
    return () => {
      ipcRenderer.removeListener('menu:new-folder', listener);
    };
  },
  onWindowSwitcher: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:window-switcher', listener);
    return () => {
      ipcRenderer.removeListener('menu:window-switcher', listener);
    };
  },
  onQuickOpen: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:quick-open', listener);
    return () => {
      ipcRenderer.removeListener('menu:quick-open', listener);
    };
  },
  onFind: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:find', listener);
    return () => {
      ipcRenderer.removeListener('menu:find', listener);
    };
  },
  onFindInNote: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:find-in-note', listener);
    return () => {
      ipcRenderer.removeListener('menu:find-in-note', listener);
    };
  },
  onAdvancedSearch: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:advanced-search', listener);
    return () => {
      ipcRenderer.removeListener('menu:advanced-search', listener);
    };
  },
  onToggleDarkMode: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:toggle-dark-mode', listener);
    return () => {
      ipcRenderer.removeListener('menu:toggle-dark-mode', listener);
    };
  },
  onToggleFolderPanel: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:toggle-folder-panel', listener);
    return () => {
      ipcRenderer.removeListener('menu:toggle-folder-panel', listener);
    };
  },
  onToggleTagsPanel: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:toggle-tags-panel', listener);
    return () => {
      ipcRenderer.removeListener('menu:toggle-tags-panel', listener);
    };
  },
  onToggleNotesListPanel: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:toggle-notes-list-panel', listener);
    return () => {
      ipcRenderer.removeListener('menu:toggle-notes-list-panel', listener);
    };
  },
  onToggleOutline: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:toggle-outline', listener);
    return () => {
      ipcRenderer.removeListener('menu:toggle-outline', listener);
    };
  },
  onCreateSnapshot: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on(MENU_CHANNELS.createSnapshot, listener);
    return () => {
      ipcRenderer.removeListener(MENU_CHANNELS.createSnapshot, listener);
    };
  },
  onViewHistory: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on(MENU_CHANNELS.viewHistory, listener);
    return () => {
      ipcRenderer.removeListener(MENU_CHANNELS.viewHistory, listener);
    };
  },
  onViewBacklinks: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on(MENU_CHANNELS.viewBacklinks, listener);
    return () => {
      ipcRenderer.removeListener(MENU_CHANNELS.viewBacklinks, listener);
    };
  },
  onItemInfo: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on(MENU_CHANNELS.itemInfo, listener);
    return () => {
      ipcRenderer.removeListener(MENU_CHANNELS.itemInfo, listener);
    };
  },
  onExportSelectedNotes: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:export-selected-notes', listener);
    return () => {
      ipcRenderer.removeListener('menu:export-selected-notes', listener);
    };
  },
  onExportAllNotes: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:export-all-notes', listener);
    return () => {
      ipcRenderer.removeListener('menu:export-all-notes', listener);
    };
  },
  onExportNoteDocx: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:export-note-docx', listener);
    return () => {
      ipcRenderer.removeListener('menu:export-note-docx', listener);
    };
  },
  onExportSelectedNotesDocx: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:export-selected-notes-docx', listener);
    return () => {
      ipcRenderer.removeListener('menu:export-selected-notes-docx', listener);
    };
  },
  onImportMarkdown: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:import-markdown', listener);
    return () => {
      ipcRenderer.removeListener('menu:import-markdown', listener);
    };
  },
  onReloadFromCRDTLogs: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:reloadFromCRDTLogs', listener);
    return () => {
      ipcRenderer.removeListener('menu:reloadFromCRDTLogs', listener);
    };
  },
  onReindexNotes: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:reindexNotes', listener);
    return () => {
      ipcRenderer.removeListener('menu:reindexNotes', listener);
    };
  },
  onRepairFolderTree: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:repairFolderTree', listener);
    return () => {
      ipcRenderer.removeListener('menu:repairFolderTree', listener);
    };
  },
  onStorageInspector: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:storageInspector', listener);
    return () => {
      ipcRenderer.removeListener('menu:storageInspector', listener);
    };
  },
  onFeatureFlags: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:featureFlags', listener);
    return () => {
      ipcRenderer.removeListener('menu:featureFlags', listener);
    };
  },
  onSemanticIndexStatus: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:semanticIndexStatus', listener);
    return () => {
      ipcRenderer.removeListener('menu:semanticIndexStatus', listener);
    };
  },
  onPrint: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:print', listener);
    return () => {
      ipcRenderer.removeListener('menu:print', listener);
    };
  },
  onPresent: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:present', listener);
    return () => {
      ipcRenderer.removeListener('menu:present', listener);
    };
  },
  onViewItemJSON: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on(MENU_CHANNELS.viewItemJSON, listener);
    return () => {
      ipcRenderer.removeListener(MENU_CHANNELS.viewItemJSON, listener);
    };
  },
  onCliInstall: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:cliInstall', listener);
    return () => {
      ipcRenderer.removeListener('menu:cliInstall', listener);
    };
  },
  onCliUninstall: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:cliUninstall', listener);
    return () => {
      ipcRenderer.removeListener('menu:cliUninstall', listener);
    };
  },
  onCliStatus: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:cliStatus', listener);
    return () => {
      ipcRenderer.removeListener('menu:cliStatus', listener);
    };
  },
  onCliReinstall: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:cliReinstall', listener);
    return () => {
      ipcRenderer.removeListener('menu:cliReinstall', listener);
    };
  },
  onInstallCliOnRemoteHost: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:installCliOnRemoteHost', listener);
    return () => {
      ipcRenderer.removeListener('menu:installCliOnRemoteHost', listener);
    };
  },
  onInstallHeadlessOnRemoteHost: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:installHeadlessOnRemoteHost', listener);
    return () => {
      ipcRenderer.removeListener('menu:installHeadlessOnRemoteHost', listener);
    };
  },
  onManageRemoteInstalls: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:manageRemoteInstalls', listener);
    return () => {
      ipcRenderer.removeListener('menu:manageRemoteInstalls', listener);
    };
  },
  onKeyboardShortcuts: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:keyboardShortcuts', listener);
    return () => {
      ipcRenderer.removeListener('menu:keyboardShortcuts', listener);
    };
  },
  onViewActivityLog: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:viewActivityLog', listener);
    return () => {
      ipcRenderer.removeListener('menu:viewActivityLog', listener);
    };
  },
  onNavigateBack: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:navigate-back', listener);
    return () => {
      ipcRenderer.removeListener('menu:navigate-back', listener);
    };
  },
  onNavigateForward: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('menu:navigate-forward', listener);
    return () => {
      ipcRenderer.removeListener('menu:navigate-forward', listener);
    };
  },
  /** Enable or disable a named menu item (by its `id` in the menu template). */
  setEnabled: (id: string, enabled: boolean): void => {
    ipcRenderer.send('menu:setEnabled', id, enabled);
  },
  /**
   * Notify the main process of the currently selected item type so it can
   * update the "View History" menu label to "View Note History" or
   * "View Task History" accordingly.
   */
  notifySelectionType: (type: 'note' | 'task' | 'channel' | null): void => {
    ipcRenderer.send('menu:notifySelectionType', type);
  },
};

export const shutdownApi = {
  onProgress: (callback: (data: { current: number; total: number }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { current: number; total: number }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('shutdown:progress', listener);
    return () => {
      ipcRenderer.removeListener('shutdown:progress', listener);
    };
  },
  onComplete: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('shutdown:complete', listener);
    return () => {
      ipcRenderer.removeListener('shutdown:complete', listener);
    };
  },
};
