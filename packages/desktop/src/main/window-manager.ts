/**
 * Window Management
 * Handles window creation, restoration, and state management
 */

import { app, BrowserWindow, dialog, screen } from 'electron';
import { join } from 'path';
import { is } from '@electron-toolkit/utils';
import { loopRecorder } from './loop-recorder';
import { attachZoomPersistence } from './zoom-persistence';

/**
 * Check if app.getAppPath() returns dist-electron/main (vs package root or asar).
 *
 * This varies by launch method:
 * - Dev mode (`pnpm dev`): package root → use dist-electron/preload/...
 * - Test with `args: ['.']`: package root → use dist-electron/preload/...
 * - Test with explicit main path: dist-electron/main → use ../preload/...
 * - Production (asar): path to asar file → use dist-electron/preload/...
 *
 * Note: asar mode uses the same paths as dev mode because app.getAppPath()
 * returns the asar file path, and Electron's virtual filesystem allows
 * accessing files inside via asar-path/dist-electron/...
 */
function isAppPathInDistElectronMain(): boolean {
  const appPath = app.getAppPath();
  return appPath.endsWith('dist-electron/main');
}

/**
 * Get the path to the preload script.
 * Exported for use by WindowPool (pool windows need the same preload as normal windows).
 */
export function getPreloadPath(): string {
  if (isAppPathInDistElectronMain()) {
    return join(app.getAppPath(), '..', 'preload/index.js');
  }
  return join(app.getAppPath(), 'dist-electron/preload/index.js');
}

/**
 * Get the path to the renderer HTML file (exported for pool window loading).
 */
export function getRendererHtmlPath(): string {
  return getRendererPath();
}

/**
 * Get the path to the renderer HTML file.
 */
function getRendererPath(): string {
  if (isAppPathInDistElectronMain()) {
    return join(app.getAppPath(), '..', 'renderer/index.html');
  }
  return join(app.getAppPath(), 'dist-electron/renderer/index.html');
}
import type { Database, WindowState } from '@notecove/shared';
import type { SqliteDatabase } from './database';
import { WindowStateManager } from './window-state-manager';
import * as fs from 'fs/promises';
import { isHeadlessTestRun } from './headless';
import { trackShow, trackShowAfter, whenShown } from './window-show-tracking';
import { addTabbedWindowWhenShown } from './tab-grouping';

export interface CreateWindowOptions {
  noteId?: string;
  headingId?: string;
  taskId?: string;
  folderId?: string;
  /**
   * When true, the window will NOT be grouped with other main windows via
   * tabbingIdentifier. Use for "New Window" (standalone) vs "New Tab".
   * Has no effect on non-macOS platforms.
   */
  standalone?: boolean;
  minimal?: boolean;
  /**
   * Only meaningful with `minimal`. When true, the minimal window joins the
   * macOS native tab group (shared tabbingIdentifier) so it can be attached as
   * a tab to the opener. Has no effect on non-macOS platforms.
   */
  tabbed?: boolean;
  syncStatus?: boolean;
  noteInfo?: boolean;
  storageInspector?: boolean;
  sdPicker?: boolean;
  attachmentsBrowser?: boolean;
  about?: boolean;
  printPreview?: boolean;
  presentation?: boolean;
  speakerNotes?: boolean;
  projectWindow?: string; // Project ID for project windows
  projectName?: string; // Project name for window title
  targetNoteId?: string;
  noteTitle?: string;
  parentWindow?: BrowserWindow;
  sdId?: string;
  sdPath?: string;
  sdName?: string;
  nearbySync?: boolean;
  bounds?: { x: number; y: number; width: number; height: number };
  isMaximized?: boolean;
  isFullScreen?: boolean;
  /** Preserved windowId from previous session (for state restoration) */
  savedWindowId?: string;
  /** Background color to set before renderer loads, preventing white flash */
  backgroundColor?: string;
  /** Delay showing window until explicitly shown (for splash screen coordination) */
  delayShow?: boolean;
}

/**
 * Get the window title based on current profile
 */
function getWindowTitle(
  isPackaged: boolean,
  selectedProfileName: string | null,
  baseTitle = 'NoteCove'
): string {
  const isDevBuild = !isPackaged;
  const devPrefix = isDevBuild ? '[DEV] ' : '';
  const profileSuffix = selectedProfileName ? ` - ${selectedProfileName}` : '';
  return `${devPrefix}${baseTitle}${profileSuffix}`;
}

/**
 * Create a new browser window with the given options
 */
export function createWindow(
  options: CreateWindowOptions | undefined,
  context: {
    isPackaged: boolean;
    selectedProfileName: string | null;
    windowStateManager: WindowStateManager | null;
    syncStatusWindow: BrowserWindow | null;
    mainWindow: BrowserWindow | null;
    allWindows: BrowserWindow[];
  }
): {
  window: BrowserWindow;
  windowId: string | undefined;
  shouldSetAsMain: boolean;
  shouldSetAsSyncStatus: boolean;
} {
  // If requesting sync status window and one already exists, just focus it
  if (options?.syncStatus && context.syncStatusWindow && !context.syncStatusWindow.isDestroyed()) {
    if (!isHeadlessTestRun()) context.syncStatusWindow.focus();
    return {
      window: context.syncStatusWindow,
      windowId: undefined,
      shouldSetAsMain: false,
      shouldSetAsSyncStatus: false,
    };
  }

  // Determine window dimensions
  const defaultWidth = options?.about
    ? 400
    : options?.attachmentsBrowser
      ? 1100
      : options?.storageInspector
        ? 1200
        : options?.sdPicker
          ? 500
          : options?.printPreview
            ? 900
            : options?.presentation
              ? 1280
              : options?.speakerNotes
                ? 600
                : options?.nearbySync
                  ? 480
                  : options?.syncStatus || options?.noteInfo
                    ? 900
                    : options?.projectWindow
                      ? 1400
                      : options?.minimal
                        ? 800
                        : 1200;
  const defaultHeight = options?.about
    ? 350
    : options?.attachmentsBrowser
      ? 750
      : options?.storageInspector
        ? 800
        : options?.sdPicker
          ? 400
          : options?.printPreview
            ? 700
            : options?.presentation
              ? 800
              : options?.speakerNotes
                ? 400
                : options?.nearbySync
                  ? 580
                  : options?.syncStatus || options?.noteInfo
                    ? 600
                    : options?.projectWindow
                      ? 900
                      : 800;

  // Determine window title
  const storageInspectorTitle = options?.storageInspector
    ? `Storage Inspector${options.sdName ? ` - ${options.sdName}` : ''}${options.sdPath ? ` (${options.sdPath})` : ''}`
    : '';
  const projectWindowTitle =
    options?.projectWindow && options?.projectName
      ? `${options.projectName} - NoteCove`
      : options?.projectWindow
        ? 'Project - NoteCove'
        : '';
  const windowTitle = options?.about
    ? 'About NoteCove'
    : options?.attachmentsBrowser
      ? getWindowTitle(context.isPackaged, context.selectedProfileName, 'Attachments Browser')
      : options?.storageInspector
        ? storageInspectorTitle
        : options?.sdPicker
          ? 'Select Storage Directory'
          : options?.printPreview
            ? 'Print Preview'
            : options?.presentation
              ? 'Presentation'
              : options?.speakerNotes
                ? 'Speaker Notes'
                : options?.nearbySync
                  ? 'Sync Nearby'
                  : options?.noteInfo && options.noteTitle
                    ? `Note Info - ${options.noteTitle}`
                    : options?.projectWindow
                      ? projectWindowTitle
                      : getWindowTitle(context.isPackaged, context.selectedProfileName);

  // Create the browser window with saved bounds or defaults
  const windowOptions: Electron.BrowserWindowConstructorOptions = {
    width: options?.bounds?.width ?? defaultWidth,
    height: options?.bounds?.height ?? defaultHeight,
    show: false,
    autoHideMenuBar: false,
    title: windowTitle,
    ...(options?.backgroundColor ? { backgroundColor: options.backgroundColor } : {}),
    webPreferences: {
      preload: getPreloadPath(),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  };

  // Set parent window for noteInfo windows (child window behavior)
  if (options?.noteInfo && options.parentWindow) {
    windowOptions.parent = options.parentWindow;
  }

  // Conditionally add x/y position (only if bounds provided)
  if (options?.bounds?.x !== undefined) {
    windowOptions.x = options.bounds.x;
  }
  if (options?.bounds?.y !== undefined) {
    windowOptions.y = options.bounds.y;
  }

  // On macOS, set tabbingIdentifier so main and project windows participate in
  // the native tab group. "New Window" (standalone: true) gets a unique identifier
  // so macOS won't auto-group it. Utility windows (presentation, about, etc.) are
  // excluded from the tab group.
  const isTabgroupWindow =
    (!options?.minimal || options.tabbed === true) &&
    !options?.syncStatus &&
    !options?.noteInfo &&
    !options?.storageInspector &&
    !options?.sdPicker &&
    !options?.attachmentsBrowser &&
    !options?.about &&
    !options?.printPreview &&
    !options?.presentation &&
    !options?.speakerNotes &&
    !options?.nearbySync;
  if (process.platform === 'darwin' && isTabgroupWindow) {
    windowOptions.tabbingIdentifier = options?.standalone
      ? `notecove-standalone-${Math.random().toString(36).slice(2)}`
      : 'notecove-main';
  }

  const newWindow = new BrowserWindow(windowOptions);
  attachZoomPersistence(newWindow);

  // Capture renderer console output into the loop recorder
  newWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    loopRecorder.recordRendererLog(level, message, line, sourceId, newWindow.id);
  });

  // Show a confirmation dialog when the renderer blocks window close due to
  // unsaved comment content. Skip in test/headless mode to avoid blocking teardown.
  // Only applies to main note/task windows (not utility windows like about, syncStatus, etc.)
  const isContentWindow =
    !options?.about &&
    !options?.syncStatus &&
    !options?.noteInfo &&
    !options?.storageInspector &&
    !options?.sdPicker &&
    !options?.attachmentsBrowser &&
    !options?.printPreview &&
    !options?.presentation &&
    !options?.speakerNotes;
  if (isContentWindow) {
    newWindow.webContents.on('will-prevent-unload', (event) => {
      const isTestMode = process.env['NODE_ENV'] === 'test' || process.env['E2E_HEADLESS'] === '1';
      if (isTestMode) {
        // Force-close in tests — don't block teardown with a native dialog
        event.preventDefault();
        return;
      }
      // Do NOT call event.preventDefault() yet — window stays open while dialog is shown.
      // If user confirms, newWindow.destroy() is called below.
      void dialog
        .showMessageBox(newWindow, {
          type: 'question',
          buttons: ['Cancel', 'Close Anyway'],
          defaultId: 0,
          cancelId: 0,
          message: 'You have unsaved comments',
          detail: 'If you close this window, your unsaved comments will be lost.',
        })
        .then(({ response }) => {
          if (response === 1) {
            // Must use destroy() — close() would re-trigger beforeunload
            newWindow.destroy();
          }
        });
    });
  }

  // Remove menu bar for About windows on Windows/Linux
  // (On macOS, the app menu is global so this only affects Windows/Linux)
  if (options?.about && process.platform !== 'darwin') {
    newWindow.setMenu(null);
  }

  // Determine window type for state tracking
  const windowType:
    | 'main'
    | 'minimal'
    | 'syncStatus'
    | 'noteInfo'
    | 'storageInspector'
    | 'sdPicker'
    | 'attachmentsBrowser'
    | 'about'
    | 'printPreview'
    | 'presentation'
    | 'speakerNotes'
    | 'projectWindow' = options?.about
    ? 'about'
    : options?.syncStatus
      ? 'syncStatus'
      : options?.noteInfo
        ? 'noteInfo'
        : options?.storageInspector
          ? 'storageInspector'
          : options?.sdPicker
            ? 'sdPicker'
            : options?.attachmentsBrowser
              ? 'attachmentsBrowser'
              : options?.printPreview
                ? 'printPreview'
                : options?.presentation
                  ? 'presentation'
                  : options?.speakerNotes
                    ? 'speakerNotes'
                    : options?.projectWindow
                      ? 'projectWindow'
                      : options?.minimal
                        ? 'minimal'
                        : 'main';

  // Register window with state manager (if available)
  let windowId: string | undefined;
  if (context.windowStateManager) {
    windowId = context.windowStateManager.registerWindow(
      newWindow,
      windowType,
      options?.noteId,
      options?.sdId,
      options?.savedWindowId, // Use saved ID for session restoration
      options?.projectWindow // Project ID for project windows
    );
  }

  // Don't show window in test/headless mode (E2E tests) — resolve immediately so
  // awaiters (e.g. addTabbedWindow call sites) aren't stuck waiting on a show()
  // that will never happen. Otherwise, rely on trackShow()'s own `show` event
  // listener: if delayShow is set (splash screen coordination), the real show()
  // happens later via showWindowsUnlessHeadless(), not here.
  if (isHeadlessTestRun()) {
    trackShowAfter(newWindow, Promise.resolve());
  } else {
    trackShow(newWindow);
  }

  newWindow.on('ready-to-show', () => {
    // Don't show if delayShow is set (splash screen coordination)
    if (!isHeadlessTestRun() && !options?.delayShow) {
      // Apply maximized/fullscreen state before showing
      if (options?.isMaximized) {
        newWindow.maximize();
      }
      if (options?.isFullScreen || options?.presentation) {
        newWindow.setFullScreen(true);
      }
      // focus-ok: inside the !isHeadless check above
      newWindow.show();
    }
  });

  newWindow.on('closed', () => {
    const index = context.allWindows.indexOf(newWindow);
    if (index > -1) {
      context.allWindows.splice(index, 1);
    }
    // Note: WindowStateManager automatically unregisters on 'closed' event
  });

  // Build URL with parameters
  const params = new URLSearchParams();
  if (windowId) {
    params.set('windowId', windowId);
  }
  if (options?.noteId) {
    params.set('noteId', options.noteId);
  }
  if (options?.headingId) {
    params.set('headingId', options.headingId);
  }
  if (options?.taskId) {
    params.set('taskId', options.taskId);
  }
  if (options?.folderId) {
    params.set('folderId', options.folderId);
  }
  if (options?.minimal) {
    params.set('minimal', 'true');
  }
  if (options?.syncStatus) {
    params.set('syncStatus', 'true');
  }
  if (options?.noteInfo) {
    params.set('noteInfo', 'true');
  }
  if (options?.storageInspector) {
    params.set('storageInspector', 'true');
  }
  if (options?.sdPicker) {
    params.set('sdPicker', 'true');
  }
  if (options?.attachmentsBrowser) {
    params.set('attachmentsBrowser', 'true');
  }
  if (options?.about) {
    params.set('about', 'true');
  }
  if (options?.printPreview) {
    params.set('printPreview', 'true');
  }
  if (options?.presentation) {
    params.set('presentation', 'true');
  }
  if (options?.speakerNotes) {
    params.set('speakerNotes', 'true');
  }
  if (options?.nearbySync) {
    params.set('nearbySync', 'true');
  }
  if (options?.projectWindow) {
    params.set('projectWindow', options.projectWindow);
  }
  if (options?.targetNoteId) {
    params.set('targetNoteId', options.targetNoteId);
  }
  if (options?.sdId) {
    params.set('sdId', options.sdId);
  }
  if (options?.sdPath) {
    params.set('sdPath', options.sdPath);
  }
  if (options?.sdName) {
    params.set('sdName', options.sdName);
  }
  if (process.env['NODE_ENV'] === 'test' || process.env['E2E_HEADLESS'] === '1') {
    params.set('testMode', '1');
  }

  const queryString = params.toString();
  const hash = queryString ? `?${queryString}` : '';

  // Load the renderer
  // In test mode, always use the built files, not the dev server
  if (process.env['NODE_ENV'] === 'test' || !is.dev || !process.env['ELECTRON_RENDERER_URL']) {
    void newWindow.loadFile(getRendererPath(), { hash: queryString });
  } else {
    const url = process.env['ELECTRON_RENDERER_URL'] + hash;
    void newWindow.loadURL(url);
  }

  // Determine if this should be the main window
  const shouldSetAsMain = context.mainWindow === null;
  const shouldSetAsSyncStatus = !!options?.syncStatus;

  return {
    window: newWindow,
    windowId,
    shouldSetAsMain,
    shouldSetAsSyncStatus,
  };
}

/**
 * Restore windows from saved state
 *
 * Loads saved window states and creates windows with their previous positions,
 * sizes, and states. Validates positions against current display configuration.
 *
 * @returns True if windows were restored, false if no saved state
 */
export async function restoreWindows(
  windowStateManager: WindowStateManager | null,
  database: Database | null,
  createWindowFn: (options?: CreateWindowOptions) => BrowserWindow
): Promise<boolean> {
  if (!windowStateManager) {
    console.log('[WindowState] No manager available, skipping restoration');
    return false;
  }

  if (!database) {
    console.log('[WindowState] No database available, skipping restoration');
    return false;
  }

  // Load saved state
  const savedStates = await windowStateManager.loadState();
  if (savedStates.length === 0) {
    console.log('[WindowState] No saved window states found');
    return false;
  }

  console.log(`[WindowState] Restoring ${savedStates.length} window(s)...`);

  // Get current display configuration for position validation
  // Handle edge cases where display APIs might fail (headless, remote sessions, etc.)
  let displays: Electron.Display[];
  let primaryBounds: { x: number; y: number; width: number; height: number };
  try {
    displays = screen.getAllDisplays();
    const primaryDisplay = screen.getPrimaryDisplay();
    primaryBounds = primaryDisplay.bounds;

    // Sanity check - if no displays, fall back to defaults
    if (displays.length === 0) {
      console.warn('[WindowState] No displays detected, using default bounds');
      primaryBounds = { x: 0, y: 0, width: 1920, height: 1080 };
      displays = [{ bounds: primaryBounds } as Electron.Display];
    }
  } catch (displayError) {
    console.error('[WindowState] Failed to get display info:', displayError);
    // Fall back to reasonable defaults
    primaryBounds = { x: 0, y: 0, width: 1920, height: 1080 };
    displays = [{ bounds: primaryBounds } as Electron.Display];
  }

  let restoredCount = 0;

  // Restore each window
  for (const state of savedStates) {
    try {
      // Step 11: Validate SD exists and is accessible
      const sdValid = await windowStateManager.validateSDForRestore(
        state.sdId,
        database,
        (path: string) => fs.access(path)
      );

      if (!sdValid) {
        console.log(`[WindowState] Skipping window with invalid SD: ${state.sdId}`);
        continue;
      }

      // Step 10: Validate note exists and is not deleted
      const { noteId: validatedNoteId, sdId: validatedSdId } =
        await windowStateManager.validateNoteForRestore(state.noteId, state.sdId, database);

      // Validate position against current displays
      const validatedState = windowStateManager.validateWindowState(
        state,
        displays.map((d) => ({ bounds: d.bounds })),
        primaryBounds
      );

      // Determine window type options
      const minimal = state.type === 'minimal';
      const syncStatus = state.type === 'syncStatus';

      console.log(
        `[WindowState] Restoring ${state.type} window at (${validatedState.bounds.x}, ${validatedState.bounds.y})`
      );

      // Create window with restored state
      // Build options, only including noteId/sdId if defined
      const windowOpts: CreateWindowOptions = {
        minimal,
        syncStatus,
        bounds: validatedState.bounds,
        isMaximized: validatedState.isMaximized,
        isFullScreen: validatedState.isFullScreen,
        savedWindowId: state.id, // Preserve windowId for panel layout restoration
      };
      if (state.taskId) {
        // Task was selected — restore as task (not note)
        windowOpts.taskId = state.taskId;
        if (state.sdId) {
          windowOpts.sdId = state.sdId;
        }
      } else {
        if (validatedNoteId !== undefined) {
          windowOpts.noteId = validatedNoteId;
        }
        if (validatedSdId !== undefined) {
          windowOpts.sdId = validatedSdId;
        }
      }
      if (state.type === 'projectWindow' && state.projectId) {
        // Validate project still exists before restoring (SD may have been removed)
        const project = await (database as SqliteDatabase)
          .getProjectRepository()
          .getProject(state.projectId);
        if (!project || project.deleted) {
          console.log(
            `[WindowState] Skipping project window - project ${state.projectId} not found or deleted`
          );
          continue;
        }
        windowOpts.projectWindow = state.projectId;
      }
      createWindowFn(windowOpts);
      restoredCount++;
    } catch (windowError) {
      // Log error but continue trying to restore other windows
      console.error(`[WindowState] Failed to restore window ${state.id}:`, windowError);
    }
  }

  // On macOS, restore tab groupings using addTabbedWindow().
  if (process.platform === 'darwin' && windowStateManager) {
    await restoreMacTabGroups(savedStates, windowStateManager);
  }

  console.log(
    `[WindowState] Window restoration complete: ${restoredCount}/${savedStates.length} windows restored`
  );
  return restoredCount > 0;
}

/**
 * Restore native macOS tab groupings from saved state via addTabbedWindow(),
 * then restore the previously-selected (frontmost) tab in each group.
 *
 * Groups saved states by tabGroupId, sorts each group by tabIndex, then calls
 * addTabbedWindow() on the anchor window for each subsequent window. The
 * anchor is the lowest-tabIndex window of type 'main' if the group has one
 * (a main window should remain the frame anchor even if a project/minimal
 * window happens to have a lower native tabIndex), otherwise the overall
 * lowest-tabIndex window, matching native tab order.
 */
async function restoreMacTabGroups(
  savedStates: WindowState[],
  windowStateManager: WindowStateManager
): Promise<void> {
  const groups = new Map<
    string,
    { id: string; type: WindowState['type']; tabIndex: number; isSelectedTab: boolean }[]
  >();
  for (const state of savedStates) {
    if (state.tabGroupId) {
      const group = groups.get(state.tabGroupId) ?? [];
      group.push({
        id: state.id,
        type: state.type,
        tabIndex: state.tabIndex ?? 0,
        isSelectedTab: state.isSelectedTab ?? false,
      });
      groups.set(state.tabGroupId, group);
    }
  }

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.tabIndex - b.tabIndex);

    const mainEntry = group.find((entry) => entry.type === 'main');
    const anchorEntry = mainEntry ?? group[0];
    if (!anchorEntry) continue;
    const anchorWin = windowStateManager.getWindowById(anchorEntry.id);
    if (!anchorWin) continue;

    // Reorder with the anchor first, then the rest in their saved tabIndex
    // order — the insertion loop and selected-tab index below must both be
    // relative to this order, not raw tabIndex order, since the anchor may
    // not be the lowest-tabIndex entry.
    const orderedGroup = [anchorEntry, ...group.filter((entry) => entry !== anchorEntry)];

    // Don't group tabs into the anchor until it (and each tab window) has actually
    // been shown — addTabbedWindow() on a not-yet-shown window causes AppKit to
    // zoom/maximize the whole tab group (gh#90). Resolve every group member's
    // show-promise concurrently — awaiting them one at a time (as the ordering
    // loop below must, for addTabbedWindow's call-order sensitivity) would
    // compound each window's SHOWN_SAFETY_TIMEOUT_MS across the whole group.
    const groupWindows = orderedGroup
      .map((entry) => windowStateManager.getWindowById(entry.id))
      .filter((win): win is BrowserWindow => win !== undefined);
    await Promise.all(groupWindows.map((win) => whenShown(win)));
    if (anchorWin.isDestroyed()) continue;

    // addTabbedWindow() inserts the new tab immediately after the anchor's own tab,
    // not after whichever tab was added most recently. Adding back-to-front (last
    // first) makes each successive insertion push the previous one further right,
    // so the final native tab order matches orderedGroup's order.
    for (let i = orderedGroup.length - 1; i >= 1; i--) {
      const entry = orderedGroup[i];
      if (!entry) continue;
      const win = windowStateManager.getWindowById(entry.id);
      if (!win) continue;
      await addTabbedWindowWhenShown(anchorWin, win);
    }

    // Restore the previously-selected (frontmost) tab, if any. If the selected
    // window/tab was closed before quit (or none was selected), there's nothing
    // valid to select, so leave the native default (first tab) in place. The
    // index is relative to orderedGroup, matching the actual resulting tab order.
    const selectedIndex = orderedGroup.findIndex((entry) => entry.isSelectedTab);
    if (selectedIndex !== -1) {
      windowStateManager.selectTabForWindow(anchorEntry.id, selectedIndex);
    }
  }
  console.log(`[WindowState] Restored ${groups.size} tab group(s)`);
}
