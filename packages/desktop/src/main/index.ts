/**
 * Electron Main Process
 */

import { setZoomStore } from './zoom-persistence';
import { wirePooledWindowShow } from './pooled-window-show';
import { addTabbedWindowWhenShown } from './tab-grouping';
import { app, BrowserWindow, dialog, ipcMain, Menu, powerMonitor } from 'electron';

// Enable explicit GC control for memory-intensive operations (e.g., note discovery)
// This makes global.gc() available, which prevents V8 major GC pauses (5-7s)
// when creating/destroying many Yjs documents in sequence.
app.commandLine.appendSwitch('js-flags', '--expose-gc');
import nodePath, { join, basename } from 'path';
import { BetterSqliteAdapter, SqliteDatabase } from './database';
import { getLoadedSDs } from './sd-loading';
import { resolveSdProblems } from './sd-problem-resolver';
import { promptSdProblem } from './sd-problem-dialog';
import { chooseReplacementSdFolder } from './sd-no-storage-prompt';
import { setPendingScratchSd } from './sd-scratch-cleanup';
import { setAttachSuggestions } from './sd-attach-suggestions';
import { inspectSdPath } from './storage/sd-inspect';
import { checkSdPath, findEncryptedSibling } from './sd-startup-check';
import { SdLifecycle } from './sd-lifecycle';
import {
  SdMigrationMonitor,
  getSdMigrationMonitor,
  setSdMigrationMonitor,
} from './sd-migration-monitor';
import { createSdKeyService } from './storage/sd-key-service-factory';
import { SdKeyService } from './storage/sd-key-service';
import {
  getSdFileSystem as getEncryptingSdFs,
  getSdKeyRegistry,
  isSdPathLocked,
} from './storage/sd-file-system';
import {
  AppendLogManager,
  SyncDirectoryStructure,
  SDMarker,
  type SDType,
  ProfileLock,
  AppStateKey,
  type FeatureFlagConfig,
  isFullUuid,
  uuidToCompact,
  generateBase32Id,
} from '@notecove/shared';
import { IPCHandlers } from './ipc';
import type { SyncStatus } from './ipc/types';
import { mainLogger } from './logger';
import {
  initTabHints,
  initTabBarVisibility,
  refreshAllTabBarVisibility,
} from './tabs/tab-switcher';
import { loopRecorder } from './loop-recorder';

// Install loop recorder early — captures all console output into circular buffer
loopRecorder.install();
import { CRDTManagerImpl, CRDTCommentObserver, type CRDTManager } from './crdt';
import { PeerPendingUpdatesRepository } from './database/peer-pending-updates-repository';
import { getSdFileSystem } from './storage/sd-file-system';
import { getDecryptedTempService } from './storage/decrypted-temp-service';
import * as fs from 'fs/promises';
import { rmSync, existsSync, readdirSync } from 'fs';
import { ConfigManager } from './config/manager';
import { compress as zstdCompress, decompress as zstdDecompress } from './utils/compression';
import { DiagnosticsManager } from './diagnostics-manager';
import { getProfileStorage } from './profile-picker';
import { parseCliArgs } from './cli/cli-parser';
import { selectProfile } from './app-profile';
// Note: initializeDefaultSD and loadAndRegisterSDs removed - SD initialization now inline
import { registerBasicIPCHandlers } from './app-ipc-setup';
import { ensureLegalAcceptance } from './legal-acceptance';
import { registerLegalHandlers } from './ipc/handlers/legal-handlers';
import { cleanupIgnoredWords } from './ipc/handlers/spellcheck-handlers';
import { registerCLIAuthHandlers } from './ipc/handlers/cli-auth-handlers';
import { ProfilePresenceManager } from './profile-presence-manager';
import { ProfilePresenceReader } from './profile-presence-reader';
import { WindowStateManager } from './window-state-manager';
import { ProjectWindowManager } from './project-window-manager';
import { InstanceRegistry } from './instance-registry';
import { createCLIServer, setCLIServerOpenFileTarget } from './cli-server/cli-server';
import { getTargetMainWindow } from './get-target-main-window';
import { getSocketPath } from '@notecove/shared/constants/paths';
import { launchMacShortcutsCompanion } from './mac-shortcuts-companion';
import * as os from 'os';
import { AUTO_CLEANUP_LOG, ELECTRON_ENV_LOG } from './debug-log-paths';
import * as crypto from 'crypto';
import {
  createMenu as createMenuImpl,
  updateViewHistoryMenuLabel,
  type MenuDependencies,
} from './menu';
import { writeSyncManifest } from './sync-manifest-writer';
import { SDWatcherManager } from './sd-watcher-manager';
import {
  createWindow as createWindowImpl,
  restoreWindows as restoreWindowsImpl,
  type CreateWindowOptions,
  getPreloadPath,
  getRendererHtmlPath,
} from './window-manager';
import { WindowPool, canClaimFromPool } from './window-pool';
import {
  registerWindow,
  listWindows,
  raiseWindowById,
  createMenuRefresher,
  noteWindowFocused,
  setProfileNameForTitles,
} from './window-list';
import type { WindowConfig } from '../preload/api/window-api';
import { is } from '@electron-toolkit/utils';
import { ensureDefaultNote } from './note-init';
import { discoverNewItems, discoverAllSDs } from './note-discovery';
import { runHeadingsBackfill } from './headings-backfill';
import { migrateSmartFolderTagNames } from './crdt/smart-folder-tag-migration';
import { getWindowBackgroundColor } from './window-background-color';
import { THEME_PRESETS } from '../renderer/src/themePresets';
import { getSelectedProfileMode, setSelectedProfileMode } from './profile-state';
import {
  registerProtocolHandlers,
  setupProtocolHandlers,
  type PathValidator,
} from './protocol-handlers';
import { SdAutoLock } from './sd-auto-lock';
import { SdLockOperations } from './storage/sd-lock-operations';
import { safeBroadcast } from './safe-broadcast';
import {
  registerWindowAllClosedHandler,
  registerLifecycleHandlers,
  setStartupTransition,
  type AppManagers,
} from './app-lifecycle';
import { createSDInitHandler, checkCloudSyncAndWarn } from './sd-init-handler';
import { indexAllNotesForSD, indexNotesWithMissingEmbeddings } from './sd-embedding-utils';
import { AutoUpdateService } from './auto-update-service';
import { EventLogRepository } from './database/event-log-repository';
import { EventLogPurger } from './events/event-log-purger';
import type { NotificationPipeline } from './services/notification-pipeline';
import { registerUpdateHandlers, unregisterUpdateHandlers } from './ipc/handlers/update-handlers';
import { StartupStageTracker } from './startup-stage-tracker';
import { emitStartupTimings } from './startup-timing-emitter';
import { SplashWindow } from './splash-window';
import { createOpenFileHandler } from './open-file-handler';
import { tryRouteFileToRunningInstance } from './open-with-router';
import { MpcIpcHandler } from './mpc/mpc-ipc-handler';
import { hasPendingShares, processPendingShares } from './incoming-share-handler';
import { emitLocalEvent } from './events/emit-local-event';
import {
  focusWindowUnlessHeadless,
  isHeadlessTestRun,
  showWindowsUnlessHeadless,
} from './headless';

// Build info is injected at bundle time by electron.vite.config.ts via Vite define().
// See tools/gen-build-info.js and src/main/env.d.ts for details.
const buildInfo = __BUILD_INFO__;

// Set the app name early, before any Electron APIs that depend on it are called.
// This ensures menus show "NoteCove" instead of the package.json name "@notecove/desktop".
app.setName('NoteCove');

// Register custom protocols (must be done before app is ready)
registerProtocolHandlers();

// Register notecove:// URL scheme so the macOS share extension can open the app
// Must be called before app is ready (per Electron docs)
if (process.platform === 'darwin') {
  app.setAsDefaultProtocolClient('notecove');
}

// Register window-all-closed handler early (before app.whenReady)
// so it's active during the profile picker → main window transition
registerWindowAllClosedHandler();

// Create the open-file handler. Pre-seed it with any file path supplied via argv
// (e.g. `notecove /path/to/file.md` from the terminal). This must happen before
// app.whenReady so the path is available when the first window is created.
const openFileHandler = createOpenFileHandler({
  initialFilePath: parseCliArgs(process.argv).filePath,
});

// Register the macOS open-file handler early (before app.whenReady) so we never
// miss a path that fires during startup.
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (app.isReady() && BrowserWindow.getAllWindows().length > 0) {
    // App is already up — target only the most recently focused main window.
    const isHeadless = isHeadlessTestRun();
    if (!isHeadless) {
      app.focus({ steal: true });
    }
    const isMain = (win: BrowserWindow) => windowStateManager?.isMainWindow(win) ?? false;
    let target = getTargetMainWindow(lastFocusedMainWindow, isMain);
    if (!target) {
      // No main window exists — create one for the import
      target = createWindow();
    }
    if (!target.isDestroyed()) {
      if (!isHeadless) {
        target.show();
        target.focus();
      }
      target.webContents.send('import:openFile', filePath);
    }
  } else {
    // App is still starting up — queue the path for consumption after startup.
    openFileHandler.queuePath(filePath);
  }
});

// Handle notecove:// URLs opened by the macOS share extension (or any external source).
// Must be registered before app.whenReady so we never miss a URL during startup.
if (process.platform === 'darwin') {
  app.on('open-url', (event, url) => {
    event.preventDefault();
    if (url === 'notecove://incoming-share') {
      void processIncomingShares();
    }
  });
}

// Electron never surfaces a rejected promise from an async menu-click or
// IPC-listener handler (e.g. addTabbedWindowWhenShown's try/catch can't help
// a caller that never awaits it) — log it instead of failing silently.
process.on('unhandledRejection', (reason) => {
  console.error('[main] Unhandled promise rejection:', reason);
});

// Disable crash reporter dialogs in test mode to prevent blocking e2e tests
if (process.env['NODE_ENV'] === 'test') {
  app.commandLine.appendSwitch('disable-breakpad');
  // Prevent crash dialogs from blocking tests
  process.on('uncaughtException', (error) => {
    console.error('[TEST MODE] Uncaught exception:', error);
  });
}

// Clear macOS saved application state in test mode to prevent "unexpectedly quit" dialogs
// This must run very early, before macOS checks for saved state
if (process.platform === 'darwin' && process.env['NODE_ENV'] === 'test') {
  const savedStateDir = join(os.homedir(), 'Library', 'Saved Application State');
  if (existsSync(savedStateDir)) {
    const electronPatterns = [/electron/i, /notecove/i];
    try {
      const entries = readdirSync(savedStateDir);
      for (const entry of entries) {
        if (
          electronPatterns.some((pattern) => pattern.test(entry)) &&
          entry.endsWith('.savedState')
        ) {
          const fullPath = join(savedStateDir, entry);
          try {
            rmSync(fullPath, { recursive: true, force: true });
          } catch {
            // Ignore errors
          }
        }
      }
    } catch {
      // Ignore errors
    }
  }
}

let mainWindow: BrowserWindow | null = null;

// Set by whenReady() once database + crdtManager are available.
// Called by the open-url handler and app.activate to process pending shares.
let processPendingSharesFn: (() => Promise<void>) | null = null;

async function processIncomingShares(): Promise<void> {
  if (processPendingSharesFn) {
    await processPendingSharesFn();
  } else if (hasPendingShares()) {
    // App not ready yet — the whenReady path will call it after setup
    console.log('[IncomingShare] Deferred — app not initialized yet');
  }
}
let lastFocusedMainWindow: BrowserWindow | null = null;
let database: SqliteDatabase | null = null;
let configManager: ConfigManager | null = null;
let selectedProfileId: string | null = null;
let sdKeyService: SdKeyService | null = null;
let sdLifecycle: SdLifecycle | null = null;
let sdAutoLock: SdAutoLock | null = null;
let handleNewStorageDirRef: (sdId: string, sdPath: string) => Promise<void> = () =>
  Promise.reject(new Error('SD init handler not ready'));
let teardownSdRef: (sdId: string) => Promise<void> = () => Promise.resolve();
let selectedProfileName: string | null = null;
let instanceRegistry: InstanceRegistry | null = null;
let cliServer: Awaited<ReturnType<typeof createCLIServer>> | null = null;

let ipcHandlers: IPCHandlers | null = null;
let mpcIpcHandler: MpcIpcHandler | null = null;
let storageManager: AppendLogManager | null = null;
let crdtManager: CRDTManager | null = null;
let diagnosticsManager: DiagnosticsManager | null = null;
let projectWindowManager: ProjectWindowManager | null = null;
let sdMarker: SDMarker | null = null;
let profileLock: ProfileLock | null = null;
let profilePresenceManager: ProfilePresenceManager | null = null;
let profilePresenceReader: ProfilePresenceReader | null = null;
let windowStateManager: WindowStateManager | null = null;
let syncStatusWindow: BrowserWindow | null = null;
const allWindows: BrowserWindow[] = [];
let freshStartRequested = false;

// Promise that resolves when the renderer signals it's ready (initial load complete)
// Used to ensure splash doesn't close before the app is actually usable
let rendererReadyPromise: Promise<void> | null = null;
let resolveRendererReady: (() => void) | null = null;

// Flag indicating splash screen is active - main windows should not auto-show
let splashActive = false;

// Windows pending show - will be shown when renderer signals ready
const pendingShowWindows: BrowserWindow[] = [];

// SD Watcher Manager: manages all watchers and sync state for Storage Directories
let sdWatcherManager: SDWatcherManager | null = null;

// Feature flags - cached at startup for menu creation
let cachedFeatureFlags: FeatureFlagConfig | null = null;

// Auto-update service
let autoUpdateService: AutoUpdateService | null = null;

// Activity log purger (daily background job)
let eventLogPurger: EventLogPurger | null = null;

/** Resolved theme background color — set before first window is created */
let cachedWindowBackgroundColor: string | undefined;

/** Always Show Tab Bar setting (gh#91) — read at startup, kept current on toggle since createMenu() builds its checkbox synchronously */
let cachedAlwaysShowTabBar = false;

/** Pre-warmed window pool — filled after initial windows are created */
let windowPool: WindowPool | null = null;
let notificationPipeline: NotificationPipeline | null = null;

/**
 * Called whenever the theme preset changes (via Settings IPC or menu).
 * Updates the cached background color and applies it to all idle pool windows
 * so pre-warmed windows don't flash the old color when claimed and shown.
 */
function handleThemeChanged(presetId: string): void {
  const preset = THEME_PRESETS.find((p) => p.id === presetId);
  if (!preset) return;
  cachedWindowBackgroundColor = preset.colors.backgroundDefault;
  windowPool?.updateBackgroundColor(preset.colors.backgroundDefault);
}

/**
 * Called whenever "Always Show Tab Bar" is toggled from the View menu.
 * Updates the cache so the next createMenu() call reflects it, and re-sweeps
 * open windows' native tab-bar visibility to apply the change immediately.
 */
function handleAlwaysShowTabBarChanged(value: boolean): void {
  cachedAlwaysShowTabBar = value;
  refreshAllTabBarVisibility(value);
}

/**
 * Try to claim a pre-warmed pool window and configure it via IPC.
 * Returns the window if successful, null if pool is empty or conditions don't apply.
 */
function claimPoolWindow(options?: CreateWindowOptions): BrowserWindow | null {
  // Pool is not used for:
  // - E2E tests (rely on URL params for window type detection)
  // - Session restore (need savedWindowId wiring via createWindowImpl)
  // - syncStatus windows that already exist (handled in createWindowImpl)
  if (!windowPool) return null;
  if (process.env['NODE_ENV'] === 'test') return null;
  if (!canClaimFromPool(options)) return null;

  const win = windowPool.claim(options, database);
  if (!win || win.isDestroyed()) return null;

  // Apply size
  const w =
    options?.bounds?.width ??
    (options?.about
      ? 400
      : options?.attachmentsBrowser
        ? 1100
        : options?.sdPicker
          ? 500
          : options?.speakerNotes
            ? 600
            : options?.presentation
              ? 1280
              : options?.nearbySync
                ? 480
                : options?.syncStatus || options?.noteInfo
                  ? 900
                  : options?.projectWindow
                    ? 1400
                    : 1200);
  const h =
    options?.bounds?.height ??
    (options?.about
      ? 350
      : options?.attachmentsBrowser
        ? 750
        : options?.sdPicker
          ? 400
          : options?.speakerNotes
            ? 400
            : options?.presentation
              ? 800
              : options?.nearbySync
                ? 580
                : options?.syncStatus || options?.noteInfo
                  ? 600
                  : options?.projectWindow
                    ? 900
                    : 800);
  win.setSize(w, h);
  if (options?.bounds?.x !== undefined && options?.bounds?.y !== undefined) {
    win.setPosition(options.bounds.x, options.bounds.y);
  }

  // Apply backgroundColor (prevents flash when window shows)
  const bgColor = options?.backgroundColor ?? cachedWindowBackgroundColor;
  if (bgColor) {
    win.setBackgroundColor(bgColor);
  }

  // Register with state manager
  const windowType: Parameters<NonNullable<typeof windowStateManager>['registerWindow']>[1] =
    options?.about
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
                  : options?.nearbySync
                    ? 'nearbySync'
                    : options?.presentation
                      ? 'presentation'
                      : options?.speakerNotes
                        ? 'speakerNotes'
                        : options?.projectWindow
                          ? 'projectWindow'
                          : options?.minimal
                            ? 'minimal'
                            : 'main';

  let windowId: string | undefined;
  if (windowStateManager) {
    windowId = windowStateManager.registerWindow(
      win,
      windowType,
      options?.noteId,
      options?.sdId,
      undefined,
      options?.projectWindow
    );
  }

  // Send window:configure IPC so renderer switches to the correct mode.
  // Only include defined fields to satisfy exactOptionalPropertyTypes.
  const config: WindowConfig = {
    ...(windowId !== undefined && { windowId }),
    ...(options?.noteId !== undefined && { noteId: options.noteId }),
    ...(options?.headingId !== undefined && { headingId: options.headingId }),
    ...(options?.taskId !== undefined && { taskId: options.taskId }),
    ...(options?.folderId !== undefined && { folderId: options.folderId }),
    ...(options?.minimal !== undefined && { minimal: options.minimal }),
    ...(options?.syncStatus !== undefined && { syncStatus: options.syncStatus }),
    ...(options?.noteInfo !== undefined && { noteInfo: options.noteInfo }),
    ...(options?.targetNoteId !== undefined && { targetNoteId: options.targetNoteId }),
    ...(options?.storageInspector !== undefined && { storageInspector: options.storageInspector }),
    ...(options?.sdId !== undefined && { sdId: options.sdId }),
    ...(options?.sdPath !== undefined && { sdPath: options.sdPath }),
    ...(options?.sdName !== undefined && { sdName: options.sdName }),
    ...(options?.sdPicker !== undefined && { sdPicker: options.sdPicker }),
    ...(options?.attachmentsBrowser !== undefined && {
      attachmentsBrowser: options.attachmentsBrowser,
    }),
    ...(options?.about !== undefined && { about: options.about }),
    ...(options?.printPreview !== undefined && { printPreview: options.printPreview }),
    ...(options?.presentation !== undefined && { presentation: options.presentation }),
    ...(options?.speakerNotes !== undefined && { speakerNotes: options.speakerNotes }),
    ...(options?.nearbySync !== undefined && { nearbySync: options.nearbySync }),
    ...(options?.projectWindow !== undefined && { projectWindow: options.projectWindow }),
  };
  win.webContents.send('window:configure', config);

  // Remove menu bar for About windows on Windows/Linux
  if (options?.about && process.platform !== 'darwin') {
    win.setMenu(null);
  }

  // Show the window after renderer acknowledges configuration
  const isHeadless = isHeadlessTestRun();
  if (!isHeadless) {
    if (options?.isMaximized) win.maximize();
    if (options?.isFullScreen || options?.presentation) win.setFullScreen(true);
  }
  wirePooledWindowShow(win, isHeadless);

  return win;
}

/** Returns true if the given options produce a main-type window (not a special-purpose window). */
function isMainWindowOptions(options?: CreateWindowOptions): boolean {
  return (
    !options?.minimal &&
    !options?.syncStatus &&
    !options?.noteInfo &&
    !options?.storageInspector &&
    !options?.sdPicker &&
    !options?.attachmentsBrowser &&
    !options?.about &&
    !options?.printPreview &&
    !options?.projectWindow &&
    !options?.presentation &&
    !options?.speakerNotes &&
    !options?.nearbySync
  );
}

/**
 * Wrapper for createWindow that manages global state
 */
function createWindow(options?: CreateWindowOptions): BrowserWindow {
  // Try pool first for instant window creation
  const poolWin = claimPoolWindow(options);
  if (poolWin) {
    allWindows.push(poolWin);
    if (options?.syncStatus) syncStatusWindow = poolWin;
    if (isMainWindowOptions(options)) {
      lastFocusedMainWindow = poolWin;
      poolWin.on('focus', () => {
        lastFocusedMainWindow = poolWin;
      });
    }
    poolWin.on('closed', () => {
      const idx = allWindows.indexOf(poolWin);
      if (idx > -1) allWindows.splice(idx, 1);
      if (mainWindow === poolWin) {
        mainWindow = null;
        createMenu();
      }
      if (syncStatusWindow === poolWin) syncStatusWindow = null;
      if (lastFocusedMainWindow === poolWin) lastFocusedMainWindow = null;
    });
    trackWindowForList(poolWin, options);
    return poolWin;
  }

  // Fall back to creating a new window
  const bgColor = options?.backgroundColor ?? cachedWindowBackgroundColor;
  // Delay showing ALL windows when splash is active
  // This ensures splash stays on top until app is fully ready
  const shouldDelayShow = splashActive;

  const result = createWindowImpl(
    {
      ...options,
      ...(bgColor !== undefined ? { backgroundColor: bgColor } : {}),
      ...(shouldDelayShow ? { delayShow: true } : {}),
    },
    {
      isPackaged: app.isPackaged,
      selectedProfileName,
      windowStateManager,
      syncStatusWindow,
      mainWindow,
      allWindows,
      database,
    }
  );

  // Track window
  allWindows.push(result.window);

  // Track pending show windows for splash coordination (ALL windows, not just main)
  if (shouldDelayShow) {
    pendingShowWindows.push(result.window);
  }

  // Update global references
  if (result.shouldSetAsMain) {
    mainWindow = result.window;
    // Refresh menu so handlers have the updated mainWindow reference
    createMenu();
  }
  if (result.shouldSetAsSyncStatus) {
    syncStatusWindow = result.window;
  }

  // Track focus for main-type windows (used for file-open targeting)
  if (isMainWindowOptions(options)) {
    lastFocusedMainWindow = result.window;
    result.window.on('focus', () => {
      lastFocusedMainWindow = result.window;
    });
  }

  // Handle cleanup on close
  result.window.on('closed', () => {
    if (mainWindow === result.window) {
      mainWindow = null;
      createMenu();
    }
    if (syncStatusWindow === result.window) {
      syncStatusWindow = null;
    }
    if (lastFocusedMainWindow === result.window) {
      lastFocusedMainWindow = null;
    }
  });

  trackWindowForList(result.window, options);
  return result.window;
}

// macOS native tabs: because windows set a `tabbingIdentifier`, the OS owns the
// "New Tab" affordances (the Cmd+T accelerator and the + button in the tab bar)
// and emits 'new-window-for-tab' instead of triggering our Window-menu item —
// so without this handler the keystroke is silently swallowed. Mirror the menu /
// window:newTab IPC behaviour by creating a window and tabbing it onto the
// focused one.
if (process.platform === 'darwin') {
  app.on('new-window-for-tab', () => {
    const focusedWindow = BrowserWindow.getFocusedWindow();
    const newWin = createWindow({ standalone: false });
    if (focusedWindow) {
      void addTabbedWindowWhenShown(focusedWindow, newWin);
    }
  });

  // Label each tab with its Cmd+N hotkey. Registered before app ready so the
  // first window is seen.
  initTabHints();

  // Force the tab bar visible on lone-tab windows when "Always Show Tab Bar"
  // is on (gh#91). Registered before app ready so the first window is seen.
  initTabBarVisibility(() => cachedAlwaysShowTabBar);
}

/**
 * Wrapper for restoreWindows that uses global state
 */
async function restoreWindows(): Promise<boolean> {
  return restoreWindowsImpl(windowStateManager, database, createWindow);
}

/**
 * Initialize database
 *
 * @param profileId - Optional profile ID for profile-specific database path
 */
async function initializeDatabase(profileId?: string): Promise<SqliteDatabase> {
  // Initialize config manager if not already done
  if (!configManager) {
    const configPath = process.env['TEST_CONFIG_PATH'] ?? undefined;
    configManager = new ConfigManager(configPath);
  }

  // Determine database path:
  // 1. Use TEST_DB_PATH if explicitly set
  // 2. If profileId provided, use profile-specific database path
  // 3. For E2E tests (NODE_ENV=test), use userData/notecove.db
  // 4. Otherwise fail - no fallback paths
  let dbPath: string;
  if (process.env['TEST_DB_PATH']) {
    dbPath = process.env['TEST_DB_PATH'];
  } else if (profileId) {
    // Use profile-specific database path
    const appDataDir = app.getPath('userData');
    const profileStorage = getProfileStorage(appDataDir);
    dbPath = profileStorage.getProfileDatabasePath(profileId);
    // Ensure profile directory exists
    await profileStorage.ensureProfileDataDir(profileId);
    console.log(`[Profile] Using profile database: ${dbPath}`);
  } else if (process.env['NODE_ENV'] === 'test') {
    // E2E tests use a temporary userData directory - create database there
    dbPath = join(app.getPath('userData'), 'notecove.db');
    console.log(`[TEST MODE] Using test database at: ${dbPath}`);
  } else {
    throw new Error(
      'No database path available. Either TEST_DB_PATH must be set or a profile must be selected.'
    );
  }

  if (process.env['NODE_ENV'] === 'test') {
    console.log(`[TEST MODE] Initializing database at: ${dbPath}`);
  }

  const adapter = new BetterSqliteAdapter(dbPath);
  const db = new SqliteDatabase(adapter);
  await db.initialize();

  if (process.env['NODE_ENV'] === 'test') {
    console.log('[TEST MODE] Database initialized successfully');
  }

  return db;
}

// App lifecycle
// Create application menu

/**
 * Wrapper function to create menu with current global state
 */
function createMenu(): void {
  const db = database; // capture to narrow type in closure
  const deps: MenuDependencies = {
    mainWindow,
    syncStatusWindow,
    allWindows,
    ipcHandlers,
    database,
    windowStateManager,
    projectWindowManager,
    selectedProfileId,
    createWindow,
    autoUpdateService,
    onThemeChanged: handleThemeChanged,
    alwaysShowTabBar: cachedAlwaysShowTabBar,
    onAlwaysShowTabBarChanged: handleAlwaysShowTabBarChanged,
  };
  if (db) {
    deps.writeSyncManifests = async () => {
      const sds = await db.getAllStorageDirs();
      const paths: string[] = [];
      for (const sd of sds) {
        const filePath = await writeSyncManifest(db, sd.id, sd.path);
        paths.push(filePath);
      }
      return paths;
    };
  }
  createMenuImpl(deps);
}

// Window menu list / Switch Window dialog (GH #41): rebuild the menu (debounced) when the
// set of windows, their titles, or the focused window changes.
const windowMenuRefresher = createMenuRefresher(
  () => allWindows,
  () => BrowserWindow.getFocusedWindow()?.id,
  createMenu
);

function trackWindowForList(win: BrowserWindow, options: CreateWindowOptions | undefined): void {
  registerWindow(win, options);
  win.on('focus', () => {
    noteWindowFocused(win);
    windowMenuRefresher.schedule();
  });
  // Blur too: when the app loses focus no window is checked in the Window menu
  win.on('blur', windowMenuRefresher.schedule);
  win.on('page-title-updated', windowMenuRefresher.schedule);
  win.on('closed', windowMenuRefresher.schedule);
  windowMenuRefresher.schedule();
}

void app.whenReady().then(async () => {
  try {
    // Plaintext from a previous run (crash, kill -9) must not linger
    await getDecryptedTempService().wipeAll();
    // Set up custom protocol handlers (nc-video://, etc.)
    // Path validator for nc-video:// protocol - validates paths are within registered SDs
    const isPathWithinSD: PathValidator = async (resolvedPath: string) => {
      if (!database) return false;
      try {
        const sds = await database.getAllStorageDirs();
        return sds.some(
          (sd) => resolvedPath === sd.path || resolvedPath.startsWith(sd.path + nodePath.sep)
        );
      } catch {
        return false;
      }
    };
    setupProtocolHandlers(isPathWithinSD);

    // Hide dock icon in headless/test mode to prevent visual artifacts during E2E tests
    if (isHeadlessTestRun()) {
      app.dock?.hide();
    }

    // Parse CLI arguments
    const cliArgs = parseCliArgs(process.argv);

    // If a file path was requested (via argv or an early open-file event) and we're not in
    // test mode, try to route it to an already-running instance. If routing succeeds the
    // caller should quit rather than showing the profile picker and starting a duplicate app.
    const isTestMode =
      !!process.env['TEST_STORAGE_DIR'] ||
      !!process.env['TEST_DB_PATH'] ||
      process.env['NODE_ENV'] === 'test';

    const openFilePath = cliArgs.filePath ?? openFileHandler.getQueuedPath();
    if (openFilePath && !isTestMode) {
      const routed = await tryRouteFileToRunningInstance(openFilePath);
      if (routed) {
        // Use app.exit() rather than app.quit() so quit-event handlers cannot
        // interfere and accidentally trigger further startup steps.
        app.exit(0);
        return;
      }
    }

    // Check for --fresh flag (skip window state restoration)
    if (cliArgs.freshStart) {
      freshStartRequested = true;
      console.log('[WindowState] Fresh start requested via --fresh flag');
    }

    // Check for --debug-profiles flag
    if (cliArgs.debugProfiles) {
      const appDataDir = app.getPath('userData');
      const profileStorage = getProfileStorage(appDataDir);
      const config = await profileStorage.loadProfiles();
      console.log('[Profile Debug] profiles.json contents:');
      console.log(JSON.stringify(config, null, 2));
    }

    // Initialize config manager early (needed for feature flag check and legal acceptance)
    // This is also initialized in initializeDatabase, but we need it here first
    if (!configManager) {
      const configPath = process.env['TEST_CONFIG_PATH'] ?? undefined;
      configManager = new ConfigManager(configPath);
    }

    // Load and cache all feature flags at startup (for menu creation and feature gating)
    cachedFeatureFlags = await configManager.getFeatureFlags();
    console.log('[FeatureFlags] Loaded at startup:', cachedFeatureFlags);

    // Debug logging for environment (test mode only)
    if (process.env['NODE_ENV'] === 'test') {
      console.log('[TEST MODE] App ready, starting initialization...');
      try {
        await fs.appendFile(
          ELECTRON_ENV_LOG,
          `\n=== New Launch ===\nNODE_ENV: ${process.env['NODE_ENV']}\nTEST_DB_PATH: ${process.env['TEST_DB_PATH']}\n`
        );
      } catch (e) {
        console.error('Failed to write env log:', e);
      }
    }

    // Register legal IPC handlers (needed for legal dialog)
    registerLegalHandlers();

    // Register CLI auth IPC handlers (DB getter is lazy — DB may not be ready yet)
    registerCLIAuthHandlers(() => database?.getAdapter() ?? null);

    // Check legal acceptance before profile selection (skip in test mode or E2E tests)
    const skipLegal = isTestMode || !!process.env['E2E_SKIP_LEGAL'];
    if (!skipLegal) {
      const legalAccepted = await ensureLegalAcceptance(configManager);
      if (!legalAccepted) {
        console.log('[Legal] User declined legal terms - exiting application');
        app.quit();
        return;
      }
    }

    // Set transition flag to prevent app.quit() when profile picker closes on Linux/Windows
    setStartupTransition(true);

    const profileResult = await selectProfile(cliArgs, isTestMode);
    if (!profileResult) {
      if (!isTestMode) {
        // User cancelled profile selection or profile lock failed; app.quit() was already
        // called inside selectProfile(). Return here to prevent the startup sequence from
        // continuing and creating a stuck splash window.
        return;
      }
      // In test/e2e mode, null means "no profile selected" — continue with defaults.
      // initializeDatabase will use the standard test database path (userData/notecove.db).
    }

    selectedProfileId = profileResult?.profileId ?? null;
    selectedProfileName = profileResult?.profileName ?? null;
    setProfileNameForTitles(selectedProfileName);
    setSelectedProfileMode(profileResult?.profileMode ?? 'local');
    profileLock = profileResult?.profileLock ?? null;
    // Capture initialization data from wizard (username/handle only)
    // Note: initialStoragePath removed - SD is created during profile creation
    const initialUsername = profileResult?.initialUsername;
    const initialHandle = profileResult?.initialHandle;

    // Initialize startup progress tracker and splash window (after profile selection)
    const isTestOrE2E =
      process.env['NODE_ENV'] === 'test' ||
      process.env['E2E_HEADLESS'] === '1' ||
      !!process.env['TEST_STORAGE_DIR'];

    const appVersion = buildInfo.isNightly
      ? `v${app.getVersion()}-nightly (${buildInfo.commit.slice(0, 7)})`
      : `v${app.getVersion()}`;

    const startupTracker = new StartupStageTracker(
      [
        { id: 'profile', label: 'Loading profile', status: 'pending' },
        { id: 'storage', label: 'Preparing storage', status: 'pending' },
        { id: 'scanning', label: 'Scanning for items', status: 'pending' },
        { id: 'loading', label: 'Loading items', status: 'pending' },
      ],
      {
        appVersion,
        onChange: (state) => {
          splashWindow.updateStages(state);
        },
      }
    );

    const splashHtmlPath = join(
      app.getAppPath(),
      app.getAppPath().endsWith('dist-electron/main')
        ? '../renderer/splash/index.html'
        : 'dist-electron/renderer/splash/index.html'
    );
    const splashPreloadPath = join(
      app.getAppPath(),
      app.getAppPath().endsWith('dist-electron/main')
        ? '../preload/splash.js'
        : 'dist-electron/preload/splash.js'
    );
    const splashWindow = new SplashWindow(splashHtmlPath, {
      testMode: isTestOrE2E,
      preloadPath: splashPreloadPath,
    });
    splashWindow.create();

    // Set splash active flag (unless in test mode where splash is disabled)
    splashActive = !isTestOrE2E;

    // Initialize database (with profile ID if selected)
    database = await initializeDatabase(selectedProfileId ?? undefined);
    {
      const zoomDb = database;
      setZoomStore({
        get: async () => {
          const raw = await zoomDb.getState(AppStateKey.ZoomFactor);
          const parsed = raw === null ? Number.NaN : Number(raw);
          return Number.isFinite(parsed) ? parsed : null;
        },
        set: (factor) => zoomDb.setState(AppStateKey.ZoomFactor, String(factor)),
      });
    }
    startupTracker.addMark('db-opened');

    startupTracker.advance('profile');

    // Initialize window state manager for session restoration
    windowStateManager = new WindowStateManager(database);
    console.log('[WindowState] Manager initialized');

    // Clean up orphaned data from deleted SDs

    const cleanupPromise = database.cleanupOrphanedData();

    cleanupPromise
      .then(() => {
        console.log('[Database] Orphaned data cleanup completed');
      })
      .catch((error: unknown) => {
        console.error('[Database] Failed to cleanup orphaned data:', error);
      });

    if (process.env['NODE_ENV'] === 'test') {
      console.log('[TEST MODE] Database ready, initializing CRDT manager...');
    }

    // Apply wizard initialization settings (if this is a new profile from wizard)
    if (initialUsername || initialHandle || getSelectedProfileMode() === 'paranoid') {
      console.log('[Init] Applying wizard initialization settings...');

      // Apply username if set
      if (initialUsername) {
        await database.setState(AppStateKey.Username, initialUsername);
        console.log(`[Init] Set username: ${initialUsername}`);
      }

      // Apply handle if set
      if (initialHandle) {
        await database.setState(AppStateKey.UserHandle, initialHandle);
        console.log(`[Init] Set handle: ${initialHandle}`);
      }

      // For paranoid mode, set link display preference to 'secure'
      if (getSelectedProfileMode() === 'paranoid') {
        await database.setState(AppStateKey.LinkDisplayPreference, 'secure');
        console.log('[Init] Set link display preference to secure (paranoid mode)');
      }

      // Clear initialization data from profile so it's not re-applied
      if (selectedProfileId) {
        const appDataDir = app.getPath('userData');
        const profileStorage = getProfileStorage(appDataDir);
        await profileStorage.clearInitializationData(selectedProfileId);
        console.log('[Init] Cleared initialization data from profile');
      }
    }

    // Initialize file system adapter
    const fsAdapter = getSdFileSystem();

    // Initialize SD marker for dev/prod safety checks

    sdMarker = new SDMarker(fsAdapter);
    const isDevBuild = !app.isPackaged;
    const currentSDType: SDType = isDevBuild ? 'dev' : 'prod';

    // Storage directories are loaded from database (created during profile creation).
    // TEST_STORAGE_DIR is only for testing.
    //
    // All SDs use UUIDs - there is no special "default" SD ID anymore.
    // The first SD created for a profile is just a regular SD with name "Default".

    // For testing: create a temporary SD if needed
    // TEST_STORAGE_DIR takes precedence, otherwise use userData/storage for E2E tests
    const existingSDs = await database.getAllStorageDirs();
    if (existingSDs.length === 0) {
      if (process.env['TEST_STORAGE_DIR']) {
        // Unit tests with explicit storage dir
        // Use deterministic ID based on path hash so multiple instances sharing
        // the same storage dir will use the same SD ID
        // TEST_SD_ID can override the hash for cross-machine sync tests
        const testStorageDir = process.env['TEST_STORAGE_DIR'];
        let testSdId: string;
        if (process.env['TEST_SD_ID']) {
          // Use explicit SD ID for cross-machine sync tests
          testSdId = process.env['TEST_SD_ID'];
          console.log(`[Storage] Using explicit test SD ID: ${testSdId}`);
        } else {
          // Use path hash for deterministic ID
          const pathHash = crypto
            .createHash('md5')
            .update(testStorageDir)
            .digest('hex')
            .slice(0, 8);
          testSdId = 'test-sd-' + pathHash;
        }
        await database.createStorageDir(testSdId, 'Test Storage', testStorageDir);
        console.log(`[Storage] Created test SD: ${testSdId} at ${testStorageDir}`);
      } else if (process.env['NODE_ENV'] === 'test') {
        // E2E tests without explicit storage dir - use userData/storage
        const testStorageDir = join(app.getPath('userData'), 'storage');
        const testSdId = 'test-sd-' + String(Date.now());
        await database.createStorageDir(testSdId, 'Test Storage', testStorageDir);
        console.log(`[Storage] Created E2E test SD: ${testSdId} at ${testStorageDir}`);
      }
    }

    // Load all SDs from database - they should have been created during profile creation
    let allStorageDirs = await database.getAllStorageDirs();
    if (allStorageDirs.length === 0) {
      throw new Error(
        'No storage directories found in database. ' +
          'SDs should be created during profile creation.'
      );
    }

    // Get the first/active SD for initialization
    const activeSD = await database.getActiveStorageDir();
    let primarySD = activeSD ?? allStorageDirs[0];
    if (!primarySD) {
      throw new Error('No primary SD found after loading storage directories');
    }
    console.log(`[Storage] Primary SD: "${primarySD.name}" (${primarySD.id}) at ${primarySD.path}`);

    // Initialize AppendLogManager with database (multi-SD aware)
    // InstanceId is unique per app installation (NOT per profile)
    // It's persisted in the database to remain stable across restarts
    let instanceId: string = process.env['INSTANCE_ID'] ?? '';
    if (!instanceId) {
      const storedInstanceId: string | null = await database.getState(AppStateKey.InstanceId);
      if (storedInstanceId) {
        // Migrate old 36-char UUID format to 22-char compact format
        if (isFullUuid(storedInstanceId)) {
          instanceId = uuidToCompact(storedInstanceId);
          await database.setState(AppStateKey.InstanceId, instanceId);
          console.log(`[InstanceId] Migrated to compact: ${storedInstanceId} → ${instanceId}`);
        } else {
          instanceId = storedInstanceId;
          console.log(`[InstanceId] Loaded existing instanceId: ${instanceId}`);
        }
      } else {
        instanceId = generateBase32Id();
        await database.setState(AppStateKey.InstanceId, instanceId);
        console.log(`[InstanceId] Generated new instanceId: ${instanceId}`);
      }
    }
    // Normalize profileId to compact form (safety net if ProfileStorage migration hasn't run)
    let profileId = selectedProfileId ?? instanceId;
    if (selectedProfileId && isFullUuid(selectedProfileId)) {
      profileId = uuidToCompact(selectedProfileId);
      console.log(`[ProfileId] Normalized to compact: ${selectedProfileId} → ${profileId}`);
    }

    // Initialize instance registry for CLI communication
    // Clean up stale instances from previous crashes
    console.log('[InstanceRegistry] Cleaning up stale instances...');
    await InstanceRegistry.cleanupStale();
    console.log('[InstanceRegistry] Stale cleanup complete');

    // Create registry instance with profile info
    instanceRegistry = new InstanceRegistry(
      instanceId,
      profileId,
      selectedProfileName ?? 'Default',
      app.getVersion()
    );

    // Start CLI server for command-line interface communication.
    // Failure here is fatal: a release that can't bind its IPC socket is broken,
    // and silently continuing produces a stale instance-registry entry that
    // makes every CLI invocation fail with a cryptic ENOENT.
    const socketPath = getSocketPath(instanceId);
    // Size the CLI server's request body limit from the configured max attachment
    // size so CLI uploads aren't capped at Fastify's 1 MiB default. The handler
    // still enforces the live configured limit on each request; raising the limit
    // at runtime requires a restart for larger uploads (surfaced in settings).
    const cliFileSizeSettings = await configManager?.getFileSizeSettings();
    cliServer = await createCLIServer({
      socketPath,
      maxFileSizeMB: cliFileSizeSettings?.maxMB,
    });
    console.log(`[CLI Server] Started on ${socketPath}`);

    // Register this instance in the registry
    await instanceRegistry.register(socketPath);
    console.log(`[InstanceRegistry] Instance registered: ${instanceId} at ${socketPath}`);

    launchMacShortcutsCompanion();

    storageManager = new AppendLogManager(
      fsAdapter,
      {
        ...database,
        getNoteSyncState: (noteId: string, sdId: string) => {
          if (!database) throw new Error('Database not initialized');
          return database.getNoteSyncState(noteId, sdId);
        },
        upsertNoteSyncState: (state) => {
          if (!database) throw new Error('Database not initialized');
          return database.upsertNoteSyncState(state);
        },
        getFolderSyncState: (sdId: string) => {
          if (!database) throw new Error('Database not initialized');
          return database.getFolderSyncState(sdId);
        },
        upsertFolderSyncState: (state) => {
          if (!database) throw new Error('Database not initialized');
          return database.upsertFolderSyncState(state);
        },
        getProjectsSyncState: (sdId: string) => {
          if (!database) throw new Error('Database not initialized');
          return database.getProjectsSyncStateRepository().getProjectsSyncState(sdId);
        },
        upsertProjectsSyncState: (state) => {
          if (!database) throw new Error('Database not initialized');
          return database.getProjectsSyncStateRepository().upsertProjectsSyncState(state);
        },
        getTaskSyncState: (taskId: string, sdId: string) => {
          if (!database) throw new Error('Database not initialized');
          return database.getTaskSyncStateRepository().getTaskSyncState(taskId, sdId);
        },
        upsertTaskSyncState: (state) => {
          if (!database) throw new Error('Database not initialized');
          return database.getTaskSyncStateRepository().upsertTaskSyncState(state);
        },
        getSmartFolderSyncState: (sdId: string) => {
          if (!database) throw new Error('Database not initialized');
          return database.getSmartFolderSyncStateRepository().getSmartFolderSyncState(sdId);
        },
        upsertSmartFolderSyncState: (state) => {
          if (!database) throw new Error('Database not initialized');
          return database.getSmartFolderSyncStateRepository().upsertSmartFolderSyncState(state);
        },
        getReferenceSyncState: (referenceId: string, sdId: string) => {
          if (!database) throw new Error('Database not initialized');
          return database
            .getReferenceSyncStateRepository()
            .getReferenceSyncState(referenceId, sdId);
        },
        upsertReferenceSyncState: (state) => {
          if (!database) throw new Error('Database not initialized');
          return database.getReferenceSyncStateRepository().upsertReferenceSyncState(state);
        },
        getChatChannelSyncState: (channelId: string, sdId: string) => {
          if (!database) throw new Error('Database not initialized');
          return database
            .getChatChannelSyncStateRepository()
            .getChatChannelSyncState(channelId, sdId);
        },
        upsertChatChannelSyncState: (state) => {
          if (!database) throw new Error('Database not initialized');
          return database.getChatChannelSyncStateRepository().upsertChatChannelSyncState(state);
        },
      },
      profileId,
      instanceId,
      {
        compress: zstdCompress,
        decompress: zstdDecompress,
      }
    );

    // Register ALL storage directories from database
    // All SDs are treated uniformly - no special "default" handling
    const skippedSdIds = new Set<string>();

    // Encrypted SDs: restore cached keys; the rest stay locked and out of every init loop
    sdKeyService = createSdKeyService({
      profileId: selectedProfileId ?? instanceId,
      sdFs: getEncryptingSdFs(),
    });
    sdLifecycle = new SdLifecycle({
      keyService: sdKeyService,
      initSd: (sdId, sdPath) => handleNewStorageDirRef(sdId, sdPath),
      teardownSd: (sdId) => teardownSdRef(sdId),
      // ensureDefaultNote is skipped at startup while the primary SD is locked
      afterUnlockInit: async (sdId) => {
        if (sdId !== primarySD?.id || !database || !crdtManager) return;
        await ensureDefaultNote(database, crdtManager, instanceId, getSelectedProfileMode());
      },
      onStateChanged: (sdId, state) => {
        safeBroadcast('sd:lockStateChanged', { sdId, state });
      },
    });

    // An SD whose folder is gone, or that was migrated to an encrypted copy, must not be
    // touched at startup (GH #42): ask what to do instead of failing or re-creating it
    const db = database;
    const sdProblems = await resolveSdProblems(
      {
        check: (sd) => checkSdPath(fsAdapter, sd.path),
        findSibling: (sd) => findEncryptedSibling(fsAdapter, sd.path),
        prompt: (info) => promptSdProblem(info, (options) => dialog.showMessageBox(options)),
        removeFromProfile: (sdId) => db.deleteStorageDir(sdId),
      },
      allStorageDirs
    );
    const frozenSdIds = sdProblems.frozen;
    const attachSuggestions = sdProblems.attach.map((a) => ({
      name: basename(a.path),
      path: a.path,
    }));
    setAttachSuggestions(attachSuggestions);
    for (const id of sdProblems.skipped) skippedSdIds.add(id);
    for (const sd of allStorageDirs) {
      if (frozenSdIds.has(sd.id)) getSdKeyRegistry().freeze(sd.path);
    }
    if (sdProblems.removed.size > 0) {
      allStorageDirs = allStorageDirs.filter((sd) => !sdProblems.removed.has(sd.id));
    }
    // Nothing left to open (e.g. the only SD was removed or is missing): let the user pick a folder
    if (!allStorageDirs.some((sd) => !skippedSdIds.has(sd.id))) {
      const choice = await chooseReplacementSdFolder({
        suggestions: attachSuggestions,
        showMessageBox: (options) => dialog.showMessageBox(options),
        showOpenDialog: (options) => dialog.showOpenDialog(options),
        inspect: (path) => inspectSdPath(fsAdapter, path),
        makeScratchFolder: () => fs.mkdtemp(join(app.getPath('userData'), 'bootstrap-')),
      });
      if (!choice) throw new Error('No storage directory available; quitting');
      const { folder, scratch } = choice;
      const newSdId = generateBase32Id();
      await database.createStorageDir(newSdId, basename(folder), folder);
      await database.setActiveStorageDir(newSdId);
      allStorageDirs = await database.getAllStorageDirs();
      console.log(`[Init] Using ${folder} as the storage directory`);
      if (scratch) setPendingScratchSd({ sdId: newSdId, path: folder });
    }
    // Never leave a skipped, removed or frozen SD as the one new notes go to
    const writableSds = allStorageDirs.filter(
      (sd) => !skippedSdIds.has(sd.id) && !frozenSdIds.has(sd.id)
    );
    const currentActive = await database.getActiveStorageDir();
    if (!currentActive || !writableSds.some((sd) => sd.id === currentActive.id)) {
      const next = writableSds[0];
      if (next) await database.setActiveStorageDir(next.id);
    }
    const nextPrimary = (await database.getActiveStorageDir()) ?? allStorageDirs[0];
    if (nextPrimary) primarySD = nextPrimary;

    const lockedSdIds = await sdLifecycle.restoreAtStartup(
      allStorageDirs.filter((sd) => !skippedSdIds.has(sd.id))
    );
    for (const sd of allStorageDirs) {
      if (skippedSdIds.has(sd.id)) continue;
      if (lockedSdIds.has(sd.id)) {
        console.log(`[Init] SD ${sd.name} (${sd.id}) is locked; deferring initialisation`);
        continue;
      }
      // A migrated SD is read-only: register it for reading, write nothing into it
      if (frozenSdIds.has(sd.id)) {
        storageManager.registerSD(sd.id, sd.path);
        console.log(`[Init] Registered read-only (migrated) SD: ${sd.name} (${sd.id})`);
        continue;
      }

      // Write the SD-TYPE marker if missing (bookkeeping only; dev-built SDs are not
      // blocked from loading in production builds, or vice versa) (skip in test mode)
      if (!process.env['TEST_STORAGE_DIR']) {
        await sdMarker.ensureMarker(sd.path, currentSDType);
      }

      // Initialize SD directory structure
      const sdConfig = { id: sd.id, path: sd.path, label: sd.name };
      const sdStructure = new SyncDirectoryStructure(fsAdapter, sdConfig);
      await sdStructure.initialize();

      // Ensure folders/logs directory exists
      const folderLogsPath = join(sd.path, 'folders', 'logs');
      await fsAdapter.mkdir(folderLogsPath);

      // Register with storage manager
      storageManager.registerSD(sd.id, sd.path);
      console.log(`[Init] Registered SD: ${sd.name} (${sd.id}) at ${sd.path}`);
    }

    // Exclude any dev SDs that were skipped above from all subsequent processing.
    // Without this filter, downstream loops would operate on unregistered SDs and panic.
    const loadedSDs = getLoadedSDs(allStorageDirs, skippedSdIds, lockedSdIds);
    startupTracker.addMark('sds-loaded', { count: loadedSDs.length });

    // Initialize CRDT manager with database reference
    // Type assertion needed due to TypeScript module resolution quirk between dist and src
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    crdtManager = new CRDTManagerImpl(storageManager as any, database);
    crdtManager.setPeerPendingUpdatesRepository(
      new PeerPendingUpdatesRepository(database.getAdapter())
    );
    startupTracker.addMark('crdt-manager-created');

    // Eagerly load folder trees for all SDs and auto-repair CRDT↔SQL divergence
    for (const sd of loadedSDs) {
      try {
        const folderTree = await crdtManager.loadFolderTree(sd.id);
        const sqlFolders = await database.getFoldersBySd(sd.id);

        const { FolderTreeHealthChecker } = await import('./crdt/folder-tree-health');
        const checker = new FolderTreeHealthChecker();
        const report = checker.checkHealth(folderTree, sqlFolders, sd.id);

        if (!report.healthy) {
          console.warn(
            `[Init] Folder tree CRDT↔SQL divergence detected for SD ${sd.id}: ` +
              `${report.missingFromSql.length} missing from SQL, ` +
              `${report.missingFromCrdt.length} missing from CRDT, ` +
              `${report.nameMismatches.length} name mismatches, ` +
              `${report.parentMismatches.length} parent mismatches`
          );
          const actions = checker.generateRepairActions(report, folderTree);
          for (const action of actions) {
            if (action.type === 'upsert_sql') {
              // Override sdId — CRDT may contain the creating instance's sdId
              // which differs from this machine's SD id under cross-machine sync
              await database.upsertFolder({ ...action.folder, sdId: sd.id });
            } else if (action.type === 'delete_sql') {
              await database.deleteFolder(action.folderId);
            }
          }
          console.log(
            `[Init] Auto-repaired folder tree for SD ${sd.id}: ${actions.length} action(s) applied`
          );
        }
      } catch (error) {
        console.error(`[Init] Failed to load/repair folder tree for SD ${sd.id}:`, error);
      }
    }

    // Load projects for all SDs on startup (Phase 4-bis)
    // This enables cross-instance project discovery without needing to access projects UI first
    console.log('[Init] Loading projects for all SDs...');
    for (const sd of loadedSDs) {
      try {
        await crdtManager.loadProjectsDoc(sd.id);
        console.log(`[Init] Loaded projects for SD: ${sd.id}`);
      } catch (error: unknown) {
        console.error(`[Init] Failed to load projects for SD ${sd.id}:`, error);
        // Don't crash the app if projects fail to load - log and continue
      }
    }
    console.log('[Init] Projects loading complete');
    startupTracker.addMark('folder-trees-loaded');
    startupTracker.addMark('projects-loaded');

    // Load smart folders for all SDs on startup
    console.log('[Init] Loading smart folders for all SDs...');
    for (const sd of loadedSDs) {
      try {
        const sfDoc = await crdtManager.loadSmartFolderDoc(sd.id);
        console.log(`[Init] Loaded smart folders for SD: ${sd.id}`);

        // Migrate tag IDs → tag names for cross-profile compatibility
        const migrated = await migrateSmartFolderTagNames(sfDoc, database);
        if (migrated > 0) {
          console.log(
            `[Init] Migrated ${migrated} smart folder(s) to name-based tag filter for SD: ${sd.id}`
          );
          await crdtManager.syncSmartFoldersToCache(sd.id);
        }
      } catch (error: unknown) {
        console.error(`[Init] Failed to load smart folders for SD ${sd.id}:`, error);
      }
    }
    console.log('[Init] Smart folders loading complete');
    startupTracker.addMark('smart-folders-loaded');

    // Sweep peer_pending_updates for rows now covered by iCloud-delivered SD files.
    // Run after all SDs are loaded so the vector clocks reflect the latest on-disk state.
    try {
      await crdtManager.runStartupSweep();
      console.log('[Init] Startup peer_pending_updates sweep complete');
    } catch (err) {
      console.warn('[Init] Startup peer_pending_updates sweep failed (non-fatal):', err);
    }
    startupTracker.addMark('peer-pending-sweep');

    startupTracker.advance('storage');

    // Note/task discovery is deferred to the background Promise after window creation.
    // On warm start the DB cache is trusted for display immediately (per ADR startup-sync-strategy).
    // On cold start (new profile) items will appear progressively as background discovery completes.

    // Apply custom folder icon to all registered SDs (idempotent, fire-and-forget)
    void (async () => {
      const { setSDFolderIcon } = await import('./sd-folder-icon');
      for (const sd of loadedSDs) {
        try {
          await setSDFolderIcon(sd.path);
        } catch (err) {
          console.warn(`[Init] Failed to set folder icon for SD ${sd.id}:`, err);
        }
      }
    })();

    // Task discovery: Tasks are discovered via activity log + polling group
    // The activity sync callbacks in sd-watcher-callbacks.ts handle task|{id}|{seq} entries
    // and will load/import tasks when detected. The polling group provides backup discovery.
    // No synchronous startup discovery needed - tasks will appear shortly after app starts.

    // Initialize ProfilePresenceManager for writing presence files to SDs
    // This enables the Stale Sync UI to show meaningful device/user names
    const platform = process.platform as 'darwin' | 'win32' | 'linux';
    profilePresenceManager = new ProfilePresenceManager(fsAdapter, database, {
      profileId: selectedProfileId ?? instanceId,
      instanceId: instanceId,
      profileName: selectedProfileName ?? 'Default',
      hostname: os.hostname(),
      platform,
      appVersion: app.getVersion(),
    });

    // Initialize ProfilePresenceReader for reading and caching presence files from SDs
    // This is used to show meaningful device names for sync operations
    profilePresenceReader = new ProfilePresenceReader(fsAdapter, database);

    // Initialize SD Watcher Manager
    sdWatcherManager = new SDWatcherManager(profilePresenceReader);

    // Set database reference for full repoll functionality
    sdWatcherManager.setDatabase(database);

    // Set up callback to broadcast when active syncs change
    sdWatcherManager.setOnActiveSyncsChanged(() => {
      const activeSyncs = sdWatcherManager?.getActiveSyncs() ?? [];
      safeBroadcast('sync:activeSyncsChanged', activeSyncs);
    });

    // Initialize polling group for tier 2 persistent polling
    sdWatcherManager.initPollingGroup();

    // A MIGRATED_TO marker (SD converted to/from encrypted elsewhere) freezes the old SD
    const migrationMonitor = new SdMigrationMonitor({
      fs: getEncryptingSdFs(),
      registry: getSdKeyRegistry(),
      listSds: () => database?.getAllStorageDirs() ?? [],
      onMigrated: (info) => safeBroadcast('sd:migrated', info),
      onCleared: (sdId) => safeBroadcast('sd:migrationCleared', { sdId }),
    });
    setSdMigrationMonitor(migrationMonitor);
    void migrationMonitor.checkOnce();
    migrationMonitor.start(30_000);

    // Lock password-mode encrypted storage spaces after the idle time set in Settings → Security
    if (sdKeyService && sdLifecycle && database) {
      const db = database;
      sdAutoLock = new SdAutoLock({
        getSetting: (key) => db.getState(key),
        getIdleSeconds: () => powerMonitor.getSystemIdleTime(),
        lockOps: new SdLockOperations({
          lifecycle: sdLifecycle,
          keyService: sdKeyService,
          db: { getAllStorageDirs: () => db.getAllStorageDirs() },
        }),
      });
      sdAutoLock.start(30_000);
    }

    // Wire deletion logger into CRDTManager for cross-instance purge discovery
    crdtManager.setDeletionLoggerCallback((sdId) => sdWatcherManager?.getDeletionLogger(sdId));

    // Lazy ref: populated after ipcHandlers is created so onPostDiscovery can reach embeddingIndexer
    // (handleNewStorageDir must be created before ipcHandlers due to chicken-and-egg ordering)
    let embeddingIndexerRef: import('./services/embedding-indexer').EmbeddingIndexer | null = null;

    // Handler for when new SD is created (for IPC and BackupManager)
    const handleNewStorageDir = createSDInitHandler({
      database,
      storageManager,
      crdtManager,
      sdWatcherManager,
      fsAdapter,
      profileId,
      instanceId,
      currentSDType,
      sdMarker,
      profilePresenceManager,
      configManager,
      onPostDiscovery: async (sdId: string) => {
        if (embeddingIndexerRef && database) {
          await indexAllNotesForSD(sdId, database, embeddingIndexerRef);
        }
      },
    });

    handleNewStorageDirRef = handleNewStorageDir;
    teardownSdRef = async (sdId: string): Promise<void> => {
      const projects = database ? await database.getProjectRepository().listProjects(sdId) : [];
      projectWindowManager?.closeProjectWindowsForSD(sdId, projects);
      if (sdWatcherManager) await sdWatcherManager.cleanupWatchers(sdId);
      storageManager?.unregisterSD(sdId);
      if (crdtManager) {
        crdtManager.removeProjectsDoc(sdId);
        crdtManager.removeSmartFolderDoc(sdId);
        crdtManager.removeFolderTree(sdId);
      }
      await getDecryptedTempService().wipeAll();
    };

    // Initialize DiagnosticsManager for advanced recovery diagnostics
    diagnosticsManager = new DiagnosticsManager(database);
    console.log('[Init] DiagnosticsManager initialized');

    // Initialize ProjectWindowManager for managing project windows
    projectWindowManager = new ProjectWindowManager();
    projectWindowManager.setDatabase(database);
    sdWatcherManager.setProjectWindowManager(projectWindowManager);
    console.log('[Init] ProjectWindowManager initialized');

    // Initialize IPC handlers (pass createWindow for testing support and SD callback)
    // Note: configManager is guaranteed to be initialized earlier in this function
    ipcHandlers = new IPCHandlers({
      crdtManager,
      database,
      configManager,
      storageManager,
      diagnosticsManager,
      logger: mainLogger,
      profileId: selectedProfileId ?? instanceId, // profileId for @-mentions
      createWindowFn: createWindow,
      onStorageDirCreated: handleNewStorageDir,
      ...(sdKeyService ? { sdKeyService } : {}),
      ...(sdLifecycle ? { sdLifecycle } : {}),
      // onStorageDirDeleted callback - clean up watchers, sync state, and cached data
      // projects is the pre-fetched list from handleDeleteStorageDir (avoids double query)
      onStorageDirDeleted: async (
        sdId: string,
        projects: { id: string; name: string }[]
      ): Promise<void> => {
        console.log(`[SD Delete] Cleaning up SD: ${sdId}`);

        // Close any open project windows for projects in this SD
        if (projectWindowManager) {
          try {
            projectWindowManager.closeProjectWindowsForSD(sdId, projects);
          } catch (error) {
            console.error(`[SD Delete] Failed to close project windows for SD ${sdId}:`, error);
          }
        }

        // Clean up watchers and sync state
        if (sdWatcherManager) {
          await sdWatcherManager.cleanupWatchers(sdId);
        }

        // Unregister from storage manager
        if (storageManager) {
          storageManager.unregisterSD(sdId);
        }

        // Remove cached CRDT docs so re-adding this SD reloads from disk
        // and in-flight loads don't write data back after deletion
        if (crdtManager) {
          crdtManager.removeProjectsDoc(sdId);
          crdtManager.removeSmartFolderDoc(sdId);
          crdtManager.removeFolderTree(sdId);
        }

        // Clean up cached profile presence data
        if (database) {
          await database.deleteProfilePresenceCacheBySd(sdId);
        }

        console.log(`[SD Delete] Cleanup complete for SD: ${sdId}`);
      },
      getDeletionLogger: (sdId: string) => sdWatcherManager?.getDeletionLogger(sdId),
      // getSyncStatus callback - returns sync status for UI indicator
      getSyncStatus: (): SyncStatus => {
        const perSd: SyncStatus['perSd'] = [];
        let totalPending = 0;

        for (const [sdId, activitySync] of (
          sdWatcherManager?.getActivitySyncs() ?? new Map()
        ).entries()) {
          const count = activitySync.getPendingSyncCount();
          const noteIds = activitySync.getPendingNoteIds();
          totalPending += count;
          // We don't have easy access to SD names here, so use sdId for now
          // The UI can look up the name if needed
          perSd.push({
            sdId,
            sdName: sdId, // Will be resolved in UI
            pendingCount: count,
            pendingNoteIds: noteIds,
            initialSyncComplete: sdWatcherManager?.hasCompletedInitialSync(sdId) ?? false,
          });
        }

        return {
          pendingCount: totalPending,
          perSd,
          isSyncing: totalPending > 0,
        };
      },
      // onUserSettingsChanged callback - update profile presence when user settings change
      onUserSettingsChanged: async (key: string, _value: string): Promise<void> => {
        if (profilePresenceManager && database) {
          console.log(`[User Settings] ${key} changed, updating profile presence`);
          // Get all connected SD paths
          const allSDs = await database.getAllStorageDirs();
          const allSDPaths = allSDs.map((sd: { id: string; path: string }) => sd.path);
          await profilePresenceManager.writePresenceToAllSDs(allSDPaths);
        }
      },
      // getPollingGroupStatus callback - returns polling group status for UI
      getPollingGroupStatus: (): import('@notecove/shared').PollingGroupStatus | null => {
        return sdWatcherManager?.getPollingGroupStatus() ?? null;
      },
      // recordRecentEdit callback - add note to polling group as recently edited
      recordRecentEdit: (noteId: string, sdId: string): void => {
        sdWatcherManager?.recordRecentEdit(noteId, sdId);
      },
      // getActiveSyncs callback - returns notes with detected changes currently being synced
      getActiveSyncs: (): { sdId: string; noteId: string }[] => {
        return sdWatcherManager?.getActiveSyncs() ?? [];
      },
      projectWindowManager,
      onThemeChanged: handleThemeChanged,
      getTargetMainWindowForFolderNav: (
        callingWindow: BrowserWindow | null
      ): BrowserWindow | null => {
        // If the calling window is already a main window, return it (preserve same-window behavior)
        if (callingWindow && windowStateManager?.isMainWindow(callingWindow)) {
          return callingWindow;
        }
        // Otherwise find the best main window to route to
        const isMain = (win: BrowserWindow) => windowStateManager?.isMainWindow(win) ?? false;
        return getTargetMainWindow(lastFocusedMainWindow, isMain);
      },
    });

    // Set CLI server context now that ipcHandlers is initialized
    if (cliServer && ipcHandlers) {
      const { setCLIServerContext } = await import('./cli-server/cli-server.js');
      setCLIServerContext(ipcHandlers.getContext());
      setCLIServerOpenFileTarget(() => {
        const isMain = (win: BrowserWindow) => windowStateManager?.isMainWindow(win) ?? false;
        return getTargetMainWindow(lastFocusedMainWindow, isMain);
      });
      console.log('[CLI Server] Context configured');
    }

    // Wire evaluator matches (from both CLI-originated and sync-originated task
    // mutations) into a coalescing buffer + OS notification, with click-to-open-task
    // navigation via the project-window focus mechanism used for task-link clicks.
    if (ipcHandlers) {
      const { wireNotificationPipeline } = await import('./services/notification-pipeline.js');
      notificationPipeline = await wireNotificationPipeline(ipcHandlers.getContext(), mainLogger);

      // Re-validate notification rules against the project's current states/types whenever
      // a state/type is removed (or, for the CLI/remote-sync paths that don't emit those
      // specific events, on any project.modified), marking newly-broken rules and alerting.
      const { wireNotificationRuleOrphanWatcher } =
        await import('./services/notification-rule-orphan-watcher.js');
      wireNotificationRuleOrphanWatcher(ipcHandlers.getContext(), notificationPipeline);
    }

    // Start the activity-log purger (daily sweep, honors retention setting)
    eventLogPurger = new EventLogPurger(new EventLogRepository(database.getAdapter()), database, {
      logger: mainLogger,
    });
    eventLogPurger.start(24 * 60 * 60 * 1000);

    // Wire EventBus into SdLifecycle (announces storage_dir.locked/unlocked over SSE)
    if (sdLifecycle && ipcHandlers) {
      sdLifecycle.setEventBus(ipcHandlers.getContext().eventBus);
    }

    // Wire EventBus and EmbeddingIndexer into SDWatcherManager
    if (sdWatcherManager && ipcHandlers) {
      sdWatcherManager.setEventBus(ipcHandlers.getContext().eventBus);
      sdWatcherManager.setInstanceId(instanceId);
      const embeddingIndexer = ipcHandlers.getContext().embeddingIndexer;
      if (embeddingIndexer) {
        sdWatcherManager.setEmbeddingIndexer(embeddingIndexer);
        // Populate the lazy ref so onPostDiscovery (in handleNewStorageDir) can use it
        embeddingIndexerRef = embeddingIndexer;
      }
    }

    // Set up broadcast callback for CRDT manager to send updates to renderer

    crdtManager.setBroadcastCallback((noteId: string, update: Uint8Array) => {
      ipcHandlers?.broadcastToAll('note:updated', noteId, update);
    });

    // Set up comment observer for live comment sync
    const commentObserver = new CRDTCommentObserver(
      (channel: string, ...args: unknown[]) => {
        ipcHandlers?.broadcastToAll(channel, ...args);
      },
      { debounceMs: 100 }
    );
    crdtManager.setCommentObserver(commentObserver);
    console.log('[Init] Comment observer initialized for live sync');

    // Set up callback to notify renderer when a note's modified timestamp updates
    // This allows the note list to reorder based on recent edits
    crdtManager.setModifiedUpdateCallback((noteId: string, modified: number) => {
      ipcHandlers?.broadcastToAll('note:modified-updated', { noteId, modified });
    });

    // Set up callback for sync event notifications (for live sync event viewer)
    crdtManager.setSyncEventCallback((event) => {
      ipcHandlers?.broadcastToAll('note:syncEvent', event);
    });

    if (process.env['NODE_ENV'] === 'test') {
      await fs.appendFile(
        AUTO_CLEANUP_LOG,
        `${new Date().toISOString()} [Init] IPC handlers created\n`
      );
      // Test-only: expose grace-period-ended state as a queryable endpoint.
      // Polls avoid missing the broadcast event that fires when runInitialSync completes.
      ipcMain.handle('test:getGracePeriodEndedSdIds', () => {
        return sdWatcherManager?.getGracePeriodEndedSdIds() ?? [];
      });
    }

    // Initialize spellchecker state from saved preference
    {
      const spellcheckVal = await database.getState('spellcheckEnabled');
      const spellcheckEnabled = spellcheckVal !== 'false'; // default: true
      const { session } = await import('electron');
      session.defaultSession.setSpellCheckerEnabled(spellcheckEnabled);
      console.log(`[Init] Spellchecker ${spellcheckEnabled ? 'enabled' : 'disabled'}`);

      // Remove any session-ignored words from the previous session
      await cleanupIgnoredWords({ database });
    }

    // Create default note if none exists
    // IMPORTANT: Do this BEFORE setupSDWatchers to prevent race condition where
    // Ensure default note exists in primary SD
    // activity sync imports empty note files before welcome note is created
    // Skipped while the primary SD is locked: it cannot be written until the user unlocks it
    if (!lockedSdIds.has(primarySD.id) && !frozenSdIds.has(primarySD.id)) {
      await ensureDefaultNote(database, crdtManager, instanceId, getSelectedProfileMode());
    }

    // Collect initial sync functions to run in background after window creation
    const initialSyncFunctions: (() => Promise<void>)[] = [];

    // Set up watchers for all SDs AFTER ensureDefaultNote
    // This ensures the welcome note is created before activity sync runs

    if (!sdWatcherManager) {
      throw new Error('SD Watcher Manager not initialized');
    }

    if (process.env['NODE_ENV'] === 'test') {
      await fs.appendFile(
        AUTO_CLEANUP_LOG,
        `${new Date().toISOString()} [Init] Default note ensured\n`
      );
    }

    // Set up watchers for all registered SDs (only if fully initialized)
    // Don't run initial sync yet - will run in background after window creation
    for (const sd of loadedSDs) {
      // Check if SD has basic structure (notes directory)
      const notesPath = join(sd.path, 'notes');
      const isInitialized = await fsAdapter.exists(notesPath);

      if (isInitialized) {
        // Ensure folders/logs exists (create if missing)
        const folderLogsPath = join(sd.path, 'folders', 'logs');
        if (!(await fsAdapter.exists(folderLogsPath))) {
          console.log(`[Init] Creating folders/logs for SD: ${sd.id}`);
          await fsAdapter.mkdir(folderLogsPath);
        }

        console.log(`[Init] Setting up watchers for SD: ${sd.id}`);
        const sdResult = await sdWatcherManager.setupSDWatchers(
          sd.id,
          sd.path,
          fsAdapter,
          profileId,
          instanceId,
          storageManager,
          crdtManager,
          database
        );
        initialSyncFunctions.push(sdResult.runInitialSync);
      } else {
        console.log(
          `[Init] Skipping watchers for SD: ${sd.id} (not fully initialized: ${sd.path})`
        );
      }
    }

    // Write profile presence to all SDs on startup
    // This enables other devices to see who is using each SD
    // (not into migrated SDs: they are read-only)
    const allSDPaths = loadedSDs.filter((sd) => !frozenSdIds.has(sd.id)).map((sd) => sd.path);
    await profilePresenceManager.writePresenceToAllSDs(allSDPaths);

    // Activity log compaction is now triggered automatically when lineCount
    // reaches the compaction threshold (100,000 entries) inside ActivityLogger.appendLine().
    // No periodic timer needed.

    if (process.env['NODE_ENV'] === 'test') {
      console.log('[TEST MODE] IPC handlers ready, creating window...');
    }

    // Register basic IPC handlers
    registerBasicIPCHandlers({
      selectedProfileId,
      instanceId,
      isPackaged: app.isPackaged,
      appVersion: app.getVersion(),
      appDataDir: app.getPath('userData'),
      buildInfo,
      getAllStorageDirPaths: async () => {
        if (!database) return [];
        const sds = await database.getAllStorageDirs();
        return sds.map((sd) => sd.path);
      },
    });

    // Register MPC (Nearby Sync) IPC handlers
    if (database && crdtManager) {
      mpcIpcHandler = new MpcIpcHandler({
        adapter: database.getAdapter(),
        crdtManager,
        instanceId,
        hostname: os.hostname(),
        appVersion: app.getVersion(),
        broadcastToAll: ipcHandlers?.broadcastToAll.bind(ipcHandlers) ?? (() => {}),
      });
      mpcIpcHandler.register();
    }

    // Window switcher (GH #41): list switchable windows and raise one
    ipcMain.handle('windows:list', (event) =>
      listWindows(allWindows, BrowserWindow.fromWebContents(event.sender)?.id)
    );
    ipcMain.handle('windows:raise', (_event, id: unknown) =>
      typeof id === 'number' ? raiseWindowById(allWindows, id) : false
    );

    // Register IPC handler for opening sync status window
    ipcMain.handle('sync:openWindow', () => {
      createWindow({ syncStatus: true });
    });

    // Register IPC handler for the renderer to pull any pending open-file path.
    // The renderer calls this once on startup; if a file was queued (via argv or
    // an open-file event that fired before the window was ready), it is returned
    // and cleared. Returns null if no path is pending.
    ipcMain.handle('import:getPendingOpenFile', () => {
      return openFileHandler.consumePath();
    });

    // Allow the renderer to enable/disable named menu items (e.g. graying out
    // "View History" when a task rather than a note is focused).
    ipcMain.on('menu:setEnabled', (_event, id: string, enabled: boolean) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById(id);
      if (item) item.enabled = enabled;
    });

    // Update "View History" label when the renderer's selection changes between
    // notes and tasks (→ "View Note History" / "View Task History").
    ipcMain.on('menu:notifySelectionType', (_event, type: 'note' | 'task' | 'channel' | null) => {
      updateViewHistoryMenuLabel(type);
    });

    // Helper to sync high-priority notes to polling group
    const syncHighPriorityNotesToPollingGroup = (): void => {
      if (windowStateManager && sdWatcherManager) {
        const openNotes = windowStateManager.getAllOpenNotes();
        const visibleNotes = windowStateManager.getAllVisibleNotes();
        sdWatcherManager.updateHighPriorityNotes(openNotes, visibleNotes);
      }
    };

    // Helper to sync high-priority tasks to polling group
    const syncHighPriorityTasksToPollingGroup = (): void => {
      if (windowStateManager && sdWatcherManager) {
        const visibleTasks = windowStateManager.getAllVisibleTasks();
        sdWatcherManager.updateHighPriorityTasks(visibleTasks);
      }
    };

    // Register window state IPC handlers (for session restoration)
    ipcMain.handle(
      'windowState:reportCurrentNote',
      (_event, windowId: string, noteId: string, sdId?: string) => {
        if (windowStateManager) {
          windowStateManager.updateNoteId(windowId, noteId, sdId);
          // Update polling group with new high-priority note set
          syncHighPriorityNotesToPollingGroup();
        }
      }
    );

    ipcMain.handle(
      'windowState:reportCurrentTask',
      (_event, windowId: string, taskId: string, sdId?: string) => {
        if (windowStateManager) {
          windowStateManager.updateTaskId(windowId, taskId, sdId);
          // Update polling group with new high-priority note set
          syncHighPriorityNotesToPollingGroup();
        }
      }
    );

    ipcMain.handle(
      'windowState:reportEditorState',
      (_event, windowId: string, editorState: { scrollTop: number; cursorPosition: number }) => {
        if (windowStateManager) {
          windowStateManager.updateEditorState(windowId, editorState);
        }
      }
    );

    ipcMain.handle(
      'windowState:reportPanelLayout',
      (
        _event,
        windowId: string,
        panelLayout: {
          panelSizes?: number[];
          leftSidebarSizes?: number[];
          showFolderPanel?: boolean;
          showTagPanel?: boolean;
        }
      ) => {
        if (windowStateManager) {
          windowStateManager.updatePanelLayout(windowId, panelLayout);
        }
      }
    );

    ipcMain.handle('windowState:getSavedState', async (_event, windowId: string) => {
      // Get saved state for a specific window from the last session
      // This is used when a restored window wants to know its previous state
      if (!windowStateManager) {
        return null;
      }
      const states = await windowStateManager.loadState();
      const state = states.find((s) => s.id === windowId);
      if (!state) {
        return null;
      }
      return {
        noteId: state.noteId,
        sdId: state.sdId,
        editorState: state.editorState,
        panelLayout: state.panelLayout,
      };
    });

    ipcMain.handle(
      'windowState:reportVisibleNotes',
      (_event, windowId: string, notes: { noteId: string; sdId: string }[]) => {
        if (windowStateManager) {
          windowStateManager.updateVisibleNotes(windowId, notes);
          // Update polling group with new high-priority note set
          syncHighPriorityNotesToPollingGroup();
        }
      }
    );

    ipcMain.handle(
      'windowState:reportVisibleTasks',
      (_event, windowId: string, tasks: { taskId: string; sdId: string }[]) => {
        if (windowStateManager) {
          windowStateManager.updateVisibleTasks(windowId, tasks);
          // Update polling group with new high-priority task set
          syncHighPriorityTasksToPollingGroup();
        }
      }
    );

    // Debug: Trigger note discovery manually (for testing the wake-from-sleep bug fix)
    ipcMain.handle('debug:triggerNoteDiscovery', async () => {
      console.log('[Debug] Manually triggering note discovery...');
      const results: { sdId: string; discovered: string[] }[] = [];

      if (!database) {
        console.error('[Debug] Database not initialized');
        return results;
      }

      try {
        const storageDirs = await database.getAllStorageDirs();

        for (const sd of storageDirs) {
          if (isSdPathLocked(sd.path)) continue;
          console.log(`[Debug] Discovering notes for SD ${sd.id}...`);
          if (crdtManager) {
            const discovered = await discoverNewItems(sd.id, sd.path, database, crdtManager);
            results.push({
              sdId: sd.id,
              discovered: Array.from(discovered),
            });
          }
        }
      } catch (error: unknown) {
        console.error('[Debug] Note discovery failed:', error);
      }

      console.log('[Debug] Note discovery complete:', results);
      return results;
    });

    // Initialize auto-update service (production only, not for nightly builds).
    // Nightly versions use semver pre-release suffixes (e.g. 0.3.11-nightly.20260329)
    // which are considered older than the same base release by semver spec, causing
    // electron-updater to offer a "downgrade" to the current release. Skipping the
    // service for nightly builds avoids this entirely.
    if (app.isPackaged && !buildInfo.isNightly) {
      autoUpdateService = new AutoUpdateService(mainLogger, app.getVersion());
      registerUpdateHandlers(autoUpdateService, ipcHandlers.broadcastToAll.bind(ipcHandlers));

      // Skip automatic checks in paranoid mode — user can still check manually via menu
      if (getSelectedProfileMode() === 'paranoid') {
        console.log('[Init] Auto-update service initialized (paranoid mode — no automatic checks)');
      } else {
        autoUpdateService.startPeriodicChecks(10_000, 4 * 60 * 60 * 1000); // 10s delay, 4h interval
        console.log('[Init] Auto-update service initialized');
      }
    }

    // Resolve window background color from theme preset (prevents white flash)
    cachedWindowBackgroundColor = await getWindowBackgroundColor(database);

    // Resolve Always Show Tab Bar setting (gh#91)
    cachedAlwaysShowTabBar = (await database.getState(AppStateKey.AlwaysShowTabBar)) === 'true';

    // Create menu
    createMenu();

    // Create promise for renderer ready (for splash timing)
    // Renderer will signal via 'app:rendererReady' IPC when initial load is complete
    rendererReadyPromise = new Promise<void>((resolve) => {
      resolveRendererReady = resolve;
    });

    // Listen for renderer ready signal
    ipcMain.once('app:rendererReady', () => {
      // Show all pending windows (were delayed for splash coordination)
      showWindowsUnlessHeadless(pendingShowWindows);
      pendingShowWindows.length = 0; // Clear the array
      // Clear splash active flag
      splashActive = false;
      // Resolve the promise so splash can close
      resolveRendererReady?.();
      resolveRendererReady = null;
    });

    // Restore windows or create default - before running initial syncs
    // This ensures the app appears quickly regardless of sync status
    let windowsRestored = false;
    if (freshStartRequested) {
      console.log('[WindowState] Skipping restoration due to fresh start');
    } else {
      try {
        windowsRestored = await restoreWindows();
      } catch (error) {
        // Window restoration failed - log error and fall back to default window
        // This prevents app crashes from corrupted window state or inaccessible displays
        console.error('[WindowState] Failed to restore windows, falling back to default:', error);
        // Clear corrupted state to prevent future failures
        try {
          await windowStateManager.clearState();
        } catch (clearError) {
          console.error('[WindowState] Failed to clear corrupted state:', clearError);
        }
        windowsRestored = false;
      }
    }

    if (!windowsRestored) {
      // No saved state or fresh start, create default window
      createWindow();
    }
    startupTracker.addMark('first-window-created');

    // Clear startup transition flag - main window is now ready
    // This re-enables normal window-all-closed behavior (quit on Linux/Windows)
    setStartupTransition(false);

    // Initialize window pool after primary windows are shown.
    // Pool windows pre-warm the renderer so secondary windows (About, Project, etc.)
    // open instantly instead of waiting for React cold-start (~1-2s).
    if (process.env['NODE_ENV'] !== 'test') {
      windowPool = new WindowPool({
        poolSize: 2,
        preloadPath: getPreloadPath(),
        loadRenderer: (win) => {
          const bgColor = cachedWindowBackgroundColor;
          if (bgColor) win.setBackgroundColor(bgColor);
          if (!is.dev || !process.env['ELECTRON_RENDERER_URL']) {
            void win.loadFile(getRendererHtmlPath(), { query: { pooled: 'true' } });
          } else {
            const devUrl = new URL(process.env['ELECTRON_RENDERER_URL']);
            devUrl.searchParams.set('pooled', 'true');
            void win.loadURL(devUrl.toString());
          }
        },
      });
      // Fill pool after a short delay so initial window takes rendering priority
      setTimeout(() => windowPool?.fill(), 1000);
    }

    // Run initial syncs and item discovery in background (non-blocking).
    // Windows appear immediately from the DB cache while this runs.
    // Item discovery handles the case where a new profile points to an existing SD with notes/tasks.
    startupTracker.advance('scanning');
    startupTracker.addMark('discovery:start');

    console.log(`[Init] Starting background sync for ${initialSyncFunctions.length} SD(s)...`);

    // Run item discovery first (for splash progress), then close splash.
    // Initial syncs (activity sync, retries, polling) run in parallel but
    // the splash doesn't wait for them — they're invisible to the user.
    const discoveryPromise = (async () => {
      console.log('[Init] Background: discovering items in all SDs...');
      startupTracker.advance('loading');
      const count = await discoverAllSDs(loadedSDs, database, crdtManager);
      if (count > 0) {
        console.log(`[Init] Background: discovered ${count} new item(s) across all SDs`);
        startupTracker.updateDetail('loading', `${count} found`);
      }
      // Wait for renderer to signal ready before closing splash.
      // Time out after 30s as a safety net for cases where the renderer
      // fails to load (e.g. dev server gone after app.relaunch()).
      if (rendererReadyPromise !== null) {
        let timedOut = false;
        await Promise.race([
          rendererReadyPromise,
          new Promise<void>((resolve) =>
            setTimeout(() => {
              timedOut = true;
              console.warn('[Init] Renderer ready timeout — closing splash without signal');
              resolve();
            }, 30_000)
          ),
        ]);
        // If we timed out, the ipcMain.once('app:rendererReady') handler never ran.
        // Show all pending windows ourselves so they aren't stuck hidden forever.
        if (timedOut) {
          showWindowsUnlessHeadless(pendingShowWindows);
          pendingShowWindows.length = 0;
          splashActive = false;
        }
      }

      // Close splash — user-visible startup is done
      startupTracker.addMark('discovery:end');
      startupTracker.complete();
      emitStartupTimings(startupTracker.getTimings());
      splashWindow.close();
    })();

    // Initial syncs run in parallel (don't block splash)
    const syncsPromise = Promise.all(initialSyncFunctions.map((fn) => fn()));

    void Promise.all([discoveryPromise, syncsPromise]).then(async () => {
      console.log('[Init] All initial syncs complete');

      // Second discovery pass: pick up tasks that failed with FK constraint during the
      // first pass (their parent projects weren't imported yet at that time — projects
      // sync in parallel and may finish after discoverAllSDs). This pass is idempotent:
      // items already in the DB are skipped.
      const postSyncDiscovered =
        database && crdtManager ? await discoverAllSDs(loadedSDs, database, crdtManager) : 0;
      if (postSyncDiscovered > 0) {
        console.log(`[Init] Post-sync discovery found ${postSyncDiscovered} additional item(s)`);
      }

      // Background: index any notes that are missing embeddings (e.g. notes from before
      // semantic search was enabled, or notes in SDs added by a different profile).
      // Fire-and-forget — errors are non-fatal.
      if (embeddingIndexerRef && database) {
        void indexNotesWithMissingEmbeddings(database, embeddingIndexerRef).catch((err) => {
          console.error('[Init] Startup missing-embeddings indexing failed:', err);
        });
      }

      // Run cleanup and recovery AFTER syncs complete
      // These operations may depend on sync state being up-to-date
      console.log('[Init] Running auto-cleanup for old deleted notes...');
      if (process.env['NODE_ENV'] === 'test') {
        await fs.appendFile(
          AUTO_CLEANUP_LOG,
          `${new Date().toISOString()} [Init] About to run auto-cleanup\n`
        );
      }
      await ipcHandlers?.runAutoCleanup(30);
      if (process.env['NODE_ENV'] === 'test') {
        await fs.appendFile(
          AUTO_CLEANUP_LOG,
          `${new Date().toISOString()} [Init] Auto-cleanup completed\n`
        );
      }

      console.log('[Init] Running auto-cleanup for old deleted chat channels...');
      await ipcHandlers?.runChannelAutoCleanup(30);

      // Run image orphan cleanup (mark-and-sweep with 14-day grace period)
      console.log('[Init] Running image orphan cleanup...');
      await ipcHandlers?.runImageCleanup(14);

      // Run OCR backfill: enqueue any PDF attachments without sidecars for background extraction
      console.log('[Init] Running OCR startup backfill...');
      void ipcHandlers?.runOcrBackfill();

      // Run one-time headings_json backfill: re-extract headings from CRDT for any
      // note whose cache was poisoned by the pre-fix formatting-tag bug (fire-and-forget,
      // gated on schema_version so it only does real work once — see headings-backfill.ts).
      if (database && crdtManager) {
        console.log('[Init] Running headings_json backfill...');
        void runHeadingsBackfill(database, crdtManager).catch((err: unknown) => {
          console.error('[Init] Headings backfill failed:', err);
        });
      }

      // Broadcast that all initial syncs are complete
      safeBroadcast('sync:all-initial-syncs-complete');

      // Check cloud sync status for all existing SDs.
      // Run after the renderer is ready so sd:cloud-sync-warning broadcasts are received.
      // Fire-and-forget; errors are non-fatal.
      if (configManager) {
        for (const sd of loadedSDs) {
          checkCloudSyncAndWarn(sd.id, sd.path, configManager).catch((err) => {
            console.error(`[Init] Cloud sync check failed for existing SD ${sd.id}:`, err);
          });
        }
      }

      // Start polling group for tier 2 persistent polling
      sdWatcherManager?.startPollingGroup();

      // Run initial full repoll to catch any changes missed while app was closed
      // This happens after initial syncs complete to avoid overwhelming the system
      void sdWatcherManager?.runFullRepoll();

      // Start the periodic full repoll timer
      sdWatcherManager?.startFullRepollTimer();
    });

    if (process.env['NODE_ENV'] === 'test') {
      console.log('[TEST MODE] Window created successfully');
    }

    // Clean up auto-update service and window pool on quit
    app.on('will-quit', () => {
      if (autoUpdateService) {
        autoUpdateService.dispose();
        unregisterUpdateHandlers();
      }
      mpcIpcHandler?.unregister();
      getSdMigrationMonitor()?.stop();
      sdAutoLock?.stop();
      getDecryptedTempService().wipeAllSync();
      eventLogPurger?.stop();
      windowPool?.destroy();
      notificationPipeline?.dispose();
    });

    // Register lifecycle handlers (before-quit, will-quit, window-all-closed, power resume)
    const appManagers: AppManagers = {
      crdtManager,
      database,
      sdWatcherManager,
      ipcHandlers,
      windowStateManager,
      profileLock,
      instanceRegistry,
      cliServer,
    };
    registerLifecycleHandlers(appManagers);

    app.on('activate', () => {
      // On macOS re-create window when dock icon is clicked
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
      // Process any pending shares (e.g. user switches to NoteCove after sharing)
      if (process.platform === 'darwin') {
        void processIncomingShares();
      }
    });

    // Wire up the share processor now that database + crdtManager are ready.
    // Also handle any share that was queued before this point.
    if (process.platform === 'darwin' && database && crdtManager) {
      const db = database;
      const crdt = crdtManager;
      processPendingSharesFn = async () => {
        const noteIds = await processPendingShares(db, crdt);
        const lastNoteId = noteIds[noteIds.length - 1];
        if (lastNoteId && mainWindow && !mainWindow.isDestroyed()) {
          focusWindowUnlessHeadless(mainWindow);
          // Emit note.opened so the renderer navigates to the new note
          const eventBus = ipcHandlers?.getContext()?.eventBus;
          if (eventBus) {
            emitLocalEvent(
              eventBus,
              'note.opened',
              { type: 'note', id: lastNoteId },
              { openSource: 'share' }
            );
          }
        }
      };
      // Process any share that came in before we were ready
      void processIncomingShares();
    }
  } catch (error) {
    console.error('Failed to initialize app:', error);
    app.quit();
  }
});
