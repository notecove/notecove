/**
 * Electron Main Process
 */

import { app, BrowserWindow, ipcMain, powerMonitor } from 'electron';

// Enable explicit GC control for memory-intensive operations (e.g., note discovery)
// This makes global.gc() available, which prevents V8 major GC pauses (5-7s)
// when creating/destroying many Yjs documents in sequence.
app.commandLine.appendSwitch('js-flags', '--expose-gc');
import { join } from 'path';
import { BetterSqliteAdapter, SqliteDatabase } from './database';
import {
  AppendLogManager,
  SyncDirectoryStructure,
  extractTitleFromDoc,
  extractTextAndSnippet,
  extractTags,
  resolveLinks,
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
import { CRDTManagerImpl, CRDTCommentObserver, type CRDTManager } from './crdt';
import { NodeFileSystemAdapter } from './storage/node-fs-adapter';
import * as fs from 'fs/promises';
import { rmSync, existsSync, readdirSync } from 'fs';
import { ConfigManager } from './config/manager';
import { compress as zstdCompress, decompress as zstdDecompress } from './utils/compression';
import { initializeTelemetry } from './telemetry/config';
import { DiagnosticsManager } from './diagnostics-manager';
import { BackupManager } from './backup-manager';
import { getProfileStorage } from './profile-picker';
import { parseCliArgs } from './cli/cli-parser';
import { WebServerManager } from './web-server/manager';
import { selectProfile } from './app-profile';
// Note: initializeDefaultSD and loadAndRegisterSDs removed - SD initialization now inline
import { registerBasicIPCHandlers } from './app-ipc-setup';
import { ensureLegalAcceptance } from './legal-acceptance';
import { registerLegalHandlers } from './ipc/handlers/legal-handlers';
import { registerCLIAuthHandlers } from './ipc/handlers/cli-auth-handlers';
import { ProfilePresenceManager } from './profile-presence-manager';
import { ProfilePresenceReader } from './profile-presence-reader';
import { WindowStateManager } from './window-state-manager';
import { ProjectWindowManager } from './project-window-manager';
import { InstanceRegistry } from './instance-registry';
import { createCLIServer } from './cli-server/cli-server';
import { getSocketPath } from '@notecove/shared/constants/paths';
import * as os from 'os';
import * as crypto from 'crypto';
import { createMenu as createMenuImpl, type MenuDependencies } from './menu';
import { SDWatcherManager } from './sd-watcher-manager';
import {
  createWindow as createWindowImpl,
  restoreWindows as restoreWindowsImpl,
  type CreateWindowOptions,
} from './window-manager';
import { ensureDefaultNote } from './note-init';
import { discoverNewNotes } from './note-discovery';
import { getSelectedProfileMode, setSelectedProfileMode } from './profile-state';
import { registerProtocolHandlers, setupProtocolHandlers } from './protocol-handlers';

// Set the app name early, before any Electron APIs that depend on it are called.
// This ensures menus show "NoteCove" instead of the package.json name "@notecove/desktop".
app.setName('NoteCove');

// Register custom protocols (must be done before app is ready)
registerProtocolHandlers();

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
let webServerManager: WebServerManager | null = null;
let database: SqliteDatabase | null = null;
let configManager: ConfigManager | null = null;
let selectedProfileId: string | null = null;
let selectedProfileName: string | null = null;
let instanceRegistry: InstanceRegistry | null = null;
let cliServer: Awaited<ReturnType<typeof createCLIServer>> | null = null;

let ipcHandlers: IPCHandlers | null = null;
let storageManager: AppendLogManager | null = null;
let crdtManager: CRDTManager | null = null;
let diagnosticsManager: DiagnosticsManager | null = null;
let backupManager: BackupManager | null = null;
let projectWindowManager: ProjectWindowManager | null = null;
let sdMarker: SDMarker | null = null;
let profileLock: ProfileLock | null = null;
let profilePresenceManager: ProfilePresenceManager | null = null;
let profilePresenceReader: ProfilePresenceReader | null = null;
let windowStateManager: WindowStateManager | null = null;
let syncStatusWindow: BrowserWindow | null = null;
const allWindows: BrowserWindow[] = [];
let freshStartRequested = false;

// SD Watcher Manager: manages all watchers and sync state for Storage Directories
let sdWatcherManager: SDWatcherManager | null = null;

// Feature flags - cached at startup for menu creation
let cachedFeatureFlags: FeatureFlagConfig | null = null;

/**
 * Wrapper for createWindow that manages global state
 */
function createWindow(options?: CreateWindowOptions): BrowserWindow {
  const result = createWindowImpl(options, {
    isPackaged: app.isPackaged,
    selectedProfileName,
    windowStateManager,
    syncStatusWindow,
    mainWindow,
    allWindows,
  });

  // Track window
  allWindows.push(result.window);

  // Update global references
  if (result.shouldSetAsMain) {
    mainWindow = result.window;
    // Refresh menu so handlers have the updated mainWindow reference
    createMenu();
  }
  if (result.shouldSetAsSyncStatus) {
    syncStatusWindow = result.window;
  }

  // Handle cleanup on close
  result.window.on('closed', () => {
    if (mainWindow === result.window) {
      mainWindow = null;
    }
    if (syncStatusWindow === result.window) {
      syncStatusWindow = null;
    }
  });

  return result.window;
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
  const deps: MenuDependencies = {
    mainWindow,
    syncStatusWindow,
    allWindows,
    ipcHandlers,
    database,
    webServerManager,
    windowStateManager,
    projectWindowManager,
    selectedProfileId,
    createWindow,
    ...(cachedFeatureFlags ? { featureFlags: cachedFeatureFlags } : {}),
  };
  createMenuImpl(deps);
}

void app.whenReady().then(async () => {
  try {
    // Set up custom protocol handlers (nc-video://, etc.)
    setupProtocolHandlers();

    // Hide dock icon in headless/test mode to prevent visual artifacts during E2E tests
    if (process.env['E2E_HEADLESS'] === '1' || process.env['NODE_ENV'] === 'test') {
      app.dock?.hide();
    }

    // Parse CLI arguments
    const cliArgs = parseCliArgs(process.argv);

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

    // Check telemetry feature flag before initializing
    if (cachedFeatureFlags.telemetry) {
      await initializeTelemetry({
        remoteMetricsEnabled: false, // Will be controlled via settings panel
        devMode: process.env['NODE_ENV'] !== 'production',
      });
      console.log('[Telemetry] OpenTelemetry initialized');
    } else {
      console.log('[Telemetry] Feature flag disabled, skipping initialization');
    }

    // Debug logging for environment (test mode only)
    if (process.env['NODE_ENV'] === 'test') {
      console.log('[TEST MODE] App ready, starting initialization...');
      try {
        await fs.appendFile(
          '/var/tmp/electron-env.log',
          `\n=== New Launch ===\nNODE_ENV: ${process.env['NODE_ENV']}\nTEST_DB_PATH: ${process.env['TEST_DB_PATH']}\n`
        );
      } catch (e) {
        console.error('Failed to write env log:', e);
      }
    }

    // Register legal IPC handlers (needed for legal dialog)
    registerLegalHandlers();

    // Register CLI auth IPC handlers
    registerCLIAuthHandlers();

    // Profile selection - skip if in test mode
    // Test mode is indicated by TEST_STORAGE_DIR, TEST_DB_PATH, or NODE_ENV=test
    const isTestMode =
      !!process.env['TEST_STORAGE_DIR'] ||
      !!process.env['TEST_DB_PATH'] ||
      process.env['NODE_ENV'] === 'test';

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

    // Track initialization data from wizard (username/handle only)
    // Note: initialStoragePath removed - SD is created during profile creation
    let initialUsername: string | undefined;
    let initialHandle: string | undefined;

    const profileResult = await selectProfile(cliArgs, isTestMode);
    if (profileResult) {
      selectedProfileId = profileResult.profileId;
      selectedProfileName = profileResult.profileName;
      setSelectedProfileMode(profileResult.profileMode);
      profileLock = profileResult.profileLock;
      // Capture initialization data from wizard
      initialUsername = profileResult.initialUsername;
      initialHandle = profileResult.initialHandle;
    }

    // Initialize database (with profile ID if selected)
    database = await initializeDatabase(selectedProfileId ?? undefined);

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
    const fsAdapter = new NodeFileSystemAdapter();

    // Initialize SD marker for dev/prod safety checks
    // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
    sdMarker = new SDMarker(fsAdapter as any);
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
    const allStorageDirs = await database.getAllStorageDirs();
    if (allStorageDirs.length === 0) {
      throw new Error(
        'No storage directories found in database. ' +
          'SDs should be created during profile creation.'
      );
    }

    // Get the first/active SD for initialization
    const activeSD = await database.getActiveStorageDir();
    const primarySD = activeSD ?? allStorageDirs[0];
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
      selectedProfileName ?? 'Default'
    );

    // Start CLI server for command-line interface communication
    const socketPath = getSocketPath(instanceId);
    try {
      cliServer = await createCLIServer({ socketPath });
      console.log(`[CLI Server] Started on ${socketPath}`);
    } catch (error: unknown) {
      console.error(
        '[CLI Server] Failed to start:',
        error instanceof Error ? error.message : String(error)
      );
      // Continue without CLI server - not critical for app operation
    }

    // Register this instance in the registry
    await instanceRegistry.register(socketPath);
    console.log(`[InstanceRegistry] Instance registered: ${instanceId} at ${socketPath}`);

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
    for (const sd of allStorageDirs) {
      // Check SD marker for safety (skip in test mode)
      if (!process.env['TEST_STORAGE_DIR']) {
        const existingMarker = await sdMarker.readSDMarker(sd.path);

        // Production build: refuse to load dev SDs
        if (!isDevBuild && existingMarker === 'dev') {
          console.warn(`[Init] Skipping dev SD in production: ${sd.name} at ${sd.path}`);
          continue;
        }

        // Ensure marker exists (will write current build type if missing)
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

    // Initialize CRDT manager with database reference
    // Type assertion needed due to TypeScript module resolution quirk between dist and src
    // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
    crdtManager = new CRDTManagerImpl(storageManager as any, database);

    // Eagerly load folder tree for primary SD on startup
    await crdtManager.loadFolderTree(primarySD.id);

    // Load projects for all SDs on startup (Phase 4-bis)
    // This enables cross-instance project discovery without needing to access projects UI first
    console.log('[Init] Loading projects for all SDs...');
    for (const sd of allStorageDirs) {
      try {
        await crdtManager.loadProjectsDoc(sd.id);
        console.log(`[Init] Loaded projects for SD: ${sd.id}`);
      } catch (error: unknown) {
        console.error(`[Init] Failed to load projects for SD ${sd.id}:`, error);
        // Don't crash the app if projects fail to load - log and continue
      }
    }
    console.log('[Init] Projects loading complete');

    // Load smart folders for all SDs on startup
    console.log('[Init] Loading smart folders for all SDs...');
    for (const sd of allStorageDirs) {
      try {
        await crdtManager.loadSmartFolderDoc(sd.id);
        console.log(`[Init] Loaded smart folders for SD: ${sd.id}`);
      } catch (error: unknown) {
        console.error(`[Init] Failed to load smart folders for SD ${sd.id}:`, error);
      }
    }
    console.log('[Init] Smart folders loading complete');

    // Discover existing notes in all SDs during startup
    // This handles the case where a new profile points to an existing SD with notes
    console.log('[Init] Discovering existing notes in all SDs...');
    for (const sd of allStorageDirs) {
      try {
        const discovered = await discoverNewNotes(sd.id, sd.path, database, crdtManager);
        if (discovered.size > 0) {
          console.log(`[Init] Discovered ${discovered.size} notes in SD ${sd.id}`);
        }
      } catch (error: unknown) {
        console.error(`[Init] Failed to discover notes in SD ${sd.id}:`, error);
      }
    }
    console.log('[Init] Note discovery complete');

    // Task discovery: Tasks are discovered via activity log + polling group
    // The activity sync callbacks in sd-watcher-callbacks.ts handle task|{id}|{seq} entries
    // and will load/import tasks when detected. The polling group provides backup discovery.
    // No synchronous startup discovery needed - tasks will appear shortly after app starts.

    // Initialize ProfilePresenceManager for writing presence files to SDs
    // This enables the Stale Sync UI to show meaningful device/user names
    const platform = process.platform as 'darwin' | 'win32' | 'linux';
    profilePresenceManager = new ProfilePresenceManager(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
      fsAdapter as any,
      database,
      {
        profileId: selectedProfileId ?? instanceId,
        instanceId: instanceId,
        profileName: selectedProfileName ?? 'Default',
        hostname: os.hostname(),
        platform,
        appVersion: app.getVersion(),
      }
    );

    // Initialize ProfilePresenceReader for reading and caching presence files from SDs
    // This is used to show meaningful device names for sync operations
    profilePresenceReader = new ProfilePresenceReader(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
      fsAdapter as any,
      database
    );

    // Initialize SD Watcher Manager
    sdWatcherManager = new SDWatcherManager(profilePresenceReader);

    // Set database reference for full repoll functionality
    sdWatcherManager.setDatabase(database);

    // Set up callback to broadcast when active syncs change
    sdWatcherManager.setOnActiveSyncsChanged(() => {
      const activeSyncs = sdWatcherManager?.getActiveSyncs() ?? [];
      BrowserWindow.getAllWindows().forEach((window) => {
        window.webContents.send('sync:activeSyncsChanged', activeSyncs);
      });
    });

    // Initialize polling group for tier 2 persistent polling
    sdWatcherManager.initPollingGroup();

    // Wire deletion logger into CRDTManager for cross-instance purge discovery
    crdtManager.setDeletionLoggerCallback((sdId) => sdWatcherManager?.getDeletionLogger(sdId));

    // Handler for when new SD is created (for IPC)
    const handleNewStorageDir = async (sdId: string, sdPath: string): Promise<void> => {
      if (!database) {
        console.error('[Init] Database not initialized');
        throw new Error('Database not initialized');
      }

      if (!storageManager) {
        console.error('[Init] StorageManager not initialized');
        throw new Error('StorageManager not initialized');
      }

      if (!crdtManager) {
        console.error('[Init] CRDTManager not initialized');
        throw new Error('CRDTManager not initialized');
      }

      // Helper to broadcast progress to all windows
      const sendProgress = (step: number, total: number, message: string) => {
        BrowserWindow.getAllWindows().forEach((window) => {
          window.webContents.send('sd:init-progress', { sdId, step, total, message });
        });
      };

      try {
        console.log(`[Init] ===== Initializing new SD: ${sdId} at ${sdPath} =====`);

        // 1. Create SD config and initialize structure
        sendProgress(1, 6, 'Creating storage directory structure...');
        console.log(`[Init] Step 1: Creating SD structure`);
        const sdConfig = { id: sdId, path: sdPath, label: '' };
        const newSdStructure = new SyncDirectoryStructure(fsAdapter, sdConfig);
        await newSdStructure.initialize();
        console.log(`[Init] Step 1: SD structure created successfully`);

        // Write SD marker file for dev/prod safety (skip in test mode)
        if (!process.env['TEST_STORAGE_DIR'] && sdMarker) {
          await sdMarker.writeSDMarker(sdPath, currentSDType);
          console.log(`[Init] Step 1.5: SD marker written (${currentSDType})`);
        }

        // 2. Ensure activity directory exists (required for watchers)
        sendProgress(2, 6, 'Setting up activity tracking...');
        const activityDir = join(sdPath, 'activity');
        console.log(`[Init] Step 2: Creating activity directory at ${activityDir}`);
        await fsAdapter.mkdir(activityDir);
        console.log(`[Init] Step 2: Activity directory created successfully`);

        // 3. Register with StorageManager
        sendProgress(3, 6, 'Registering storage directory...');
        console.log(`[Init] Step 3: Registering with StorageManager`);
        storageManager.registerSD(sdId, sdPath);
        console.log(`[Init] Step 3: Registered with StorageManager`);

        // 4. Load folder tree for this SD
        sendProgress(4, 6, 'Loading folder structure...');
        console.log(`[Init] Step 4: Loading folder tree`);
        await crdtManager.loadFolderTree(sdId);
        console.log(`[Init] Step 4: Folder tree loaded`);

        // 4.5. Load projects for this SD (Phase 4-bis)
        // This ensures projects are immediately available after SD registration
        console.log(`[Init] Step 4.5: Loading projects`);
        try {
          await crdtManager.loadProjectsDoc(sdId);
          console.log(`[Init] Step 4.5: Projects loaded`);
        } catch (error: unknown) {
          console.error(`[Init] Step 4.5: Failed to load projects:`, error);
          // Don't fail the entire SD registration if projects fail to load
        }

        // 4.6. Load smart folders for this SD
        console.log(`[Init] Step 4.6: Loading smart folders`);
        try {
          await crdtManager.loadSmartFolderDoc(sdId);
          console.log(`[Init] Step 4.6: Smart folders loaded`);
        } catch (error: unknown) {
          console.error(`[Init] Step 4.6: Failed to load smart folders:`, error);
        }

        // 5. Set up watchers for this SD
        sendProgress(5, 6, 'Setting up file watchers...');
        console.log(`[Init] Step 5: Setting up watchers`);
        if (!sdWatcherManager) {
          throw new Error('SD Watcher Manager not initialized');
        }
        const sdWatcherResult = await sdWatcherManager.setupSDWatchers(
          sdId,
          sdPath,
          fsAdapter,
          profileId,
          instanceId,
          storageManager,
          crdtManager,
          database
        );
        // For runtime SD addition, run initial sync in background (non-blocking)
        // This allows the UI to respond immediately while sync happens asynchronously
        void sdWatcherResult.runInitialSync().then(() => {
          console.log(`[Init] Step 5: Initial sync complete for SD: ${sdId}`);
        });
        console.log(`[Init] Step 5: Watchers set up, initial sync running in background`);

        // 5.5 Write profile presence to the new SD
        if (profilePresenceManager) {
          await profilePresenceManager.writePresence(sdPath);
          console.log(`[Init] Step 5.5: Profile presence written`);
        }

        // 6. Scan for existing notes on disk and load them into database
        console.log(`[Init] Step 6: Scanning for existing notes`);
        try {
          const notesDir = join(sdPath, 'notes');
          const noteDirectories = await fsAdapter.listFiles(notesDir);
          let loadedCount = 0;

          // Filter to count only valid note IDs (same logic as loading loop)
          const isValidNoteId = (id: string): boolean => {
            return (
              !id.startsWith('.') &&
              id.length > 0 &&
              id !== 'undefined' &&
              id !== 'Icon' &&
              !id.includes('\r') &&
              id !== 'desktop.ini' &&
              id !== 'Thumbs.db' &&
              !/\s\(\d+\)$/.test(id) &&
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
            );
          };

          const totalNotes = noteDirectories.filter(isValidNoteId).length;

          sendProgress(6, 6, `Loading ${totalNotes} notes and indexing tags...`);

          for (const noteId of noteDirectories) {
            // Skip invalid note IDs and system files
            if (!isValidNoteId(noteId)) {
              console.log(`[Init] Skipping invalid/system file: ${noteId}`);
              continue;
            }

            // Check if note is already in database
            const existingNote = await database.getNote(noteId);
            if (existingNote) continue;

            try {
              // Load note from disk
              await crdtManager.loadNote(noteId, sdId);

              // Extract metadata and insert into database
              const noteDoc = crdtManager.getNoteDoc(noteId);
              const doc = crdtManager.getDocument(noteId);
              if (doc) {
                const crdtMetadata = noteDoc?.getMetadata();
                const folderId = crdtMetadata?.folderId ?? null;
                // Extract title and strip any HTML/XML tags that might be present
                let title = extractTitleFromDoc(doc, 'content');
                // Strip HTML/XML tags from title
                title = title.replace(/<[^>]+>/g, '').trim() || 'Untitled';

                // Extract text content for tag indexing and caching
                const content = doc.getXmlFragment('content');
                const { contentText, contentPreview } = extractTextAndSnippet(content, 200);

                // Resolve [[uuid]] links to [[title]] in title and preview
                const linkResolver = async (linkNoteId: string) => {
                  // database is guaranteed to be non-null at this point (checked above)
                  if (!database) return null;
                  const linkedNote = await database.getNote(linkNoteId);
                  return linkedNote?.title ?? null;
                };
                const resolvedTitle = await resolveLinks(title, linkResolver);
                const resolvedPreview = await resolveLinks(contentPreview, linkResolver);

                await database.upsertNote({
                  id: noteId,
                  title: resolvedTitle,
                  sdId,
                  folderId,
                  created: crdtMetadata?.created ?? Date.now(),
                  modified: crdtMetadata?.modified ?? Date.now(),
                  deleted: crdtMetadata?.deleted ?? false,
                  pinned: crdtMetadata?.pinned ?? false,
                  contentPreview: resolvedPreview,
                  contentText,
                });

                // Extract and index tags
                const tags = extractTags(contentText);
                for (const tagName of tags) {
                  const tag =
                    (await database.getTagByName(tagName)) ?? (await database.createTag(tagName));
                  await database.addTagToNote(noteId, tag.id);
                }

                loadedCount++;
              }
            } catch (error) {
              console.error(`[Init] Failed to load note ${noteId}:`, error);
            }
          }

          console.log(`[Init] Step 6: Loaded ${loadedCount} existing notes from disk`);
        } catch (error) {
          console.error(`[Init] Failed to scan for existing notes:`, error);
        }

        // Send completion
        BrowserWindow.getAllWindows().forEach((window) => {
          window.webContents.send('sd:init-complete', { sdId });
        });

        console.log(`[Init] ===== Successfully initialized new SD: ${sdId} =====`);
      } catch (error) {
        console.error(`[Init] ERROR initializing new SD ${sdId}:`, error);

        // Send error
        BrowserWindow.getAllWindows().forEach((window) => {
          window.webContents.send('sd:init-error', {
            sdId,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
        });

        throw error;
      }
    };

    // Initialize DiagnosticsManager for advanced recovery diagnostics
    diagnosticsManager = new DiagnosticsManager(database);
    console.log('[Init] DiagnosticsManager initialized');

    // Initialize BackupManager for backup and restore operations
    const userDataPath = app.getPath('userData');
    const testBackupDir = process.env['TEST_BACKUP_DIR'];
    // In test mode, pass the explicit database path (TEST_DB_PATH)
    // since the database is not in the default userData location
    const testDbPathForBackup = process.env['TEST_DB_PATH'];
    backupManager = new BackupManager(
      database,
      userDataPath,
      testBackupDir,
      handleNewStorageDir,
      testDbPathForBackup
    );
    console.log('[Init] BackupManager initialized');

    // Initialize ProjectWindowManager for managing project windows
    projectWindowManager = new ProjectWindowManager();
    projectWindowManager.setDatabase(database);
    console.log('[Init] ProjectWindowManager initialized');

    // Initialize IPC handlers (pass createWindow for testing support and SD callback)
    // Note: configManager is guaranteed to be initialized earlier in this function
    ipcHandlers = new IPCHandlers(
      crdtManager,
      database,
      configManager,
      storageManager,
      diagnosticsManager,
      backupManager,
      selectedProfileId ?? instanceId, // profileId for @-mentions
      createWindow,
      handleNewStorageDir,
      // onStorageDirDeleted callback - clean up watchers, sync state, and cached data
      async (sdId: string): Promise<void> => {
        console.log(`[SD Delete] Cleaning up SD: ${sdId}`);

        // Close any open project windows for projects in this SD
        if (projectWindowManager && database) {
          try {
            const projects = await database.getProjectRepository().listProjects(sdId);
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

        // Clean up cached profile presence data
        if (database) {
          await database.deleteProfilePresenceCacheBySd(sdId);
        }

        console.log(`[SD Delete] Cleanup complete for SD: ${sdId}`);
      },
      (sdId: string) => sdWatcherManager?.getDeletionLogger(sdId),
      // getSyncStatus callback - returns sync status for UI indicator
      (): SyncStatus => {
        const perSd: SyncStatus['perSd'] = [];
        let totalPending = 0;

        /* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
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
          });
        }
        /* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */

        return {
          pendingCount: totalPending,
          perSd,
          isSyncing: totalPending > 0,
        };
      },
      // onUserSettingsChanged callback - update profile presence when user settings change
      async (key: string, _value: string): Promise<void> => {
        if (profilePresenceManager && database) {
          console.log(`[User Settings] ${key} changed, updating profile presence`);
          // Get all connected SD paths
          const allSDs = await database.getAllStorageDirs();
          const allSDPaths = allSDs.map((sd: { id: string; path: string }) => sd.path);
          await profilePresenceManager.writePresenceToAllSDs(allSDPaths);
        }
      },
      // stopWebServer callback - stop web server when feature flag is disabled
      async (): Promise<void> => {
        if (webServerManager?.isRunning()) {
          await webServerManager.stop();
          console.log('[FeatureFlags] Web server stopped');
        }
      },
      // getPollingGroupStatus callback - returns polling group status for UI
      (): import('@notecove/shared').PollingGroupStatus | null => {
        return sdWatcherManager?.getPollingGroupStatus() ?? null;
      },
      // recordRecentEdit callback - add note to polling group as recently edited
      (noteId: string, sdId: string): void => {
        sdWatcherManager?.recordRecentEdit(noteId, sdId);
      },
      // getActiveSyncs callback - returns notes with detected changes currently being synced
      (): { sdId: string; noteId: string }[] => {
        return sdWatcherManager?.getActiveSyncs() ?? [];
      },
      projectWindowManager
    );

    // Set CLI server context now that ipcHandlers is initialized
    if (cliServer && ipcHandlers) {
      const { setCLIServerContext } = await import('./cli-server/cli-server.js');
      setCLIServerContext(ipcHandlers.getContext());
      console.log('[CLI Server] Context configured');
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
        '/var/tmp/auto-cleanup.log',
        `${new Date().toISOString()} [Init] IPC handlers created\n`
      );
    }

    // Initialize WebServerManager
    webServerManager = new WebServerManager({
      database,
      crdtManager,
      ipcHandlers,
      configManager,
    });
    await webServerManager.initialize();
    console.log('[Init] WebServerManager initialized');

    // Create default note if none exists
    // IMPORTANT: Do this BEFORE setupSDWatchers to prevent race condition where
    // Ensure default note exists in primary SD
    // activity sync imports empty note files before welcome note is created
    await ensureDefaultNote(database, crdtManager, instanceId, getSelectedProfileMode());

    // Collect initial sync functions to run in background after window creation
    const initialSyncFunctions: (() => Promise<void>)[] = [];

    // Set up watchers for all SDs AFTER ensureDefaultNote
    // This ensures the welcome note is created before activity sync runs

    if (!sdWatcherManager) {
      throw new Error('SD Watcher Manager not initialized');
    }

    if (process.env['NODE_ENV'] === 'test') {
      await fs.appendFile(
        '/var/tmp/auto-cleanup.log',
        `${new Date().toISOString()} [Init] Default note ensured\n`
      );
    }

    // Set up watchers for all registered SDs (only if fully initialized)
    // Don't run initial sync yet - will run in background after window creation
    for (const sd of allStorageDirs) {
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
    const allSDPaths = allStorageDirs.map((sd) => sd.path);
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
      webServerManager,
      createMenu,
    });

    // Register IPC handler for opening sync status window
    ipcMain.handle('sync:openWindow', () => {
      createWindow({ syncStatus: true });
    });

    // Helper to sync high-priority notes to polling group
    const syncHighPriorityNotesToPollingGroup = (): void => {
      if (windowStateManager && sdWatcherManager) {
        const openNotes = windowStateManager.getAllOpenNotes();
        const visibleNotes = windowStateManager.getAllVisibleNotes();
        sdWatcherManager.updateHighPriorityNotes(openNotes, visibleNotes);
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
          console.log(`[Debug] Discovering notes for SD ${sd.id}...`);
          if (crdtManager) {
            const discovered = await discoverNewNotes(sd.id, sd.path, database, crdtManager);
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

    // Create menu
    createMenu();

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

    // Run initial syncs in background (non-blocking)
    // This allows the window to appear immediately while sync happens in background
    console.log(`[Init] Starting background sync for ${initialSyncFunctions.length} SD(s)...`);
    void Promise.all(initialSyncFunctions.map((fn) => fn())).then(async () => {
      console.log('[Init] All initial syncs complete');

      // Run cleanup and recovery AFTER syncs complete
      // These operations may depend on sync state being up-to-date
      console.log('[Init] Running auto-cleanup for old deleted notes...');
      if (process.env['NODE_ENV'] === 'test') {
        await fs.appendFile(
          '/var/tmp/auto-cleanup.log',
          `${new Date().toISOString()} [Init] About to run auto-cleanup\n`
        );
      }
      await ipcHandlers?.runAutoCleanup(30);
      if (process.env['NODE_ENV'] === 'test') {
        await fs.appendFile(
          '/var/tmp/auto-cleanup.log',
          `${new Date().toISOString()} [Init] Auto-cleanup completed\n`
        );
      }

      // Run image orphan cleanup (mark-and-sweep with 14-day grace period)
      console.log('[Init] Running image orphan cleanup...');
      await ipcHandlers?.runImageCleanup(14);

      // Broadcast that all initial syncs are complete
      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send('sync:all-initial-syncs-complete');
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

    app.on('activate', () => {
      // On macOS re-create window when dock icon is clicked
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  } catch (error) {
    console.error('Failed to initialize app:', error);
    app.quit();
  }
});

void app.on('window-all-closed', () => {
  // On macOS, keep app running unless explicitly quit
  // The isExplicitQuit flag ensures quit continues after before-quit
  // saves window state and calls app.quit() again
  if (process.platform !== 'darwin' || isExplicitQuit) {
    app.quit();
  }
});

// Handle system resume from sleep/suspend
// This triggers a sync from other instances to catch up on changes made while sleeping
powerMonitor.on('resume', () => {
  console.log('[PowerMonitor] System resumed from sleep, triggering activity and deletion sync...');

  // Sync all storage directories - activity sync
  /* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
  for (const [sdId, activitySync] of (
    sdWatcherManager?.getActivitySyncs() ?? new Map()
  ).entries()) {
    console.log(`[PowerMonitor] Syncing activity for SD ${sdId}...`);
    void (async () => {
      try {
        const affectedNotes = await activitySync.syncFromOtherInstances();
        console.log(
          `[PowerMonitor] SD ${sdId} activity sync complete, affected notes:`,
          Array.from(affectedNotes)
        );

        // Broadcast updates to all windows if there were changes
        if (affectedNotes.size > 0) {
          const noteIds = Array.from(affectedNotes);
          /* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('note:externalUpdate', {
              operation: 'sync-resume',
              noteIds,
            });
          }
        }
      } catch (error) {
        console.error(`[PowerMonitor] Failed to sync activity for SD ${sdId}:`, error);
      }
    })();
  }

  // Sync all storage directories - deletion sync
  /* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
  for (const [sdId, deletionSync] of (
    sdWatcherManager?.getDeletionSyncs() ?? new Map()
  ).entries()) {
    console.log(`[PowerMonitor] Syncing deletions for SD ${sdId}...`);
    void (async () => {
      try {
        const deletedNotes = await deletionSync.syncFromOtherInstances();
        console.log(
          `[PowerMonitor] SD ${sdId} deletion sync complete, deleted notes:`,
          Array.from(deletedNotes)
        );
        /* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
      } catch (error) {
        console.error(`[PowerMonitor] Failed to sync deletions for SD ${sdId}:`, error);
      }
    })();
  }

  // After a delay, scan for notes that exist on disk but not in the database
  // This handles the case where activity sync timeout before CRDT files arrived
  // The delay gives cloud storage time to finish syncing
  setTimeout(() => {
    console.log('[PowerMonitor] Starting note discovery scan...');

    // Get all storage directories
    void (async () => {
      if (!database) {
        console.error('[PowerMonitor] Database not initialized');
        return;
      }

      try {
        const storageDirs = await database.getAllStorageDirs();

        for (const sd of storageDirs) {
          console.log(`[PowerMonitor] Discovering notes for SD ${sd.id}...`);
          try {
            if (crdtManager) {
              const discovered = await discoverNewNotes(sd.id, sd.path, database, crdtManager);
              if (discovered.size > 0) {
                console.log(
                  `[PowerMonitor] Discovered ${discovered.size} new notes in SD ${sd.id}:`,
                  Array.from(discovered)
                );
              } else {
                console.log(`[PowerMonitor] No new notes discovered in SD ${sd.id}`);
              }
            }
          } catch (error: unknown) {
            console.error(`[PowerMonitor] Failed to discover notes for SD ${sd.id}:`, error);
          }
        }

        console.log('[PowerMonitor] Note discovery scan complete');
      } catch (error: unknown) {
        console.error('[PowerMonitor] Failed to get storage directories:', error);
      }
    })();
  }, 5000); // 5 second delay to let cloud storage catch up
});

// Clean up on app quit
// Note: We use before-quit for window state (before windows close)
// and will-quit for async cleanup (after windows close)
let isQuitting = false;
// Track explicit quit requests to ensure quit continues on macOS
// (macOS normally keeps app running when windows close)
let isExplicitQuit = false;

// Save window state and CRDT snapshots BEFORE windows close
// The before-quit event fires before any windows are destroyed
let beforeQuitSaved = false;
app.on('before-quit', (event) => {
  // Mark that an explicit quit was requested (for window-all-closed on macOS)
  isExplicitQuit = true;

  if (isQuitting || beforeQuitSaved) return; // Already saved or in shutdown

  // Save state - this must complete before windows close
  // IMPORTANT: CRDT snapshots must be saved here because once windows close,
  // notes are unloaded and editCount is reset, causing flushSnapshots to skip them
  event.preventDefault();
  beforeQuitSaved = true;

  console.log('[App] Saving state (before-quit)...');

  void (async () => {
    try {
      // 1. Save CRDT snapshots FIRST (while notes are still loaded)
      if (crdtManager) {
        console.log('[App] Flushing CRDT updates before quit...');
        await crdtManager.flush();
        const pendingCount = crdtManager.getPendingSnapshotCount();
        if (pendingCount > 0) {
          console.log(`[App] Creating pre-quit snapshots for ${pendingCount} notes...`);
          await crdtManager.flushSnapshots();
          console.log('[App] Pre-quit snapshots saved');
        }
      }

      // 2. Save window state
      if (windowStateManager) {
        const states = windowStateManager.getCurrentState();
        console.log(`[App] Captured ${states.length} window state(s)`);
        await windowStateManager.saveState();
        console.log('[App] Window state saved to database');
      }
    } catch (error) {
      console.error('[App] Failed to save state before quit:', error);
    }
    // Continue with quit now that state is saved
    app.quit();
  })();
});

app.on('will-quit', (event) => {
  if (isQuitting) {
    // Already cleaned up, allow quit to proceed
    return;
  }

  // Prevent quit until cleanup is done
  event.preventDefault();
  isQuitting = true;

  console.log('[App] Starting graceful shutdown...');

  // In test mode, add a timeout to force quit if cleanup hangs
  // E2E_FAST_SHUTDOWN allows fast shutdown even when NODE_ENV !== 'test'
  // (e.g., profile-picker tests that need to show the picker UI)
  const isTestMode = process.env['NODE_ENV'] === 'test' || process.env['E2E_FAST_SHUTDOWN'] === '1';
  if (isTestMode) {
    setTimeout(() => {
      console.warn('[App] Shutdown timeout reached in test mode, forcing quit');
      app.exit(0); // Use 0 to avoid triggering crash detection
    }, 4000); // 4 second timeout in test mode (tests wait 5 seconds)
  }

  // Perform async cleanup
  void (async () => {
    try {
      // 0. Dispose window state manager (state already saved in before-quit)
      if (windowStateManager) {
        windowStateManager.dispose();
        windowStateManager = null;
      }

      // 1. Final flush of any remaining CRDT updates
      // Note: Snapshots were already saved in before-quit (while notes were still loaded)
      const manager = crdtManager;
      if (manager) {
        console.log('[App] Final CRDT flush...');
        await manager.flush();
        console.log('[App] CRDT updates flushed');

        // 2. Destroy CRDT manager
        console.log('[App] Destroying CRDT manager...');
        manager.destroy();
      }

      // 3. Stop web server if running
      if (webServerManager?.isRunning()) {
        console.log('[App] Stopping web server...');
        await webServerManager.stop();
        console.log('[App] Web server stopped');
      }

      // 4. Destroy IPC handlers
      if (ipcHandlers) {
        console.log('[App] Destroying IPC handlers...');
        ipcHandlers.destroy();
      }

      // 5. Clean up all SD watchers and syncs
      if (sdWatcherManager) {
        // Stop polling group first
        sdWatcherManager.stopPollingGroup();
        // Wait for pending syncs with timeout (shorter in test mode)
        const syncTimeout = isTestMode ? 1000 : 5000;
        await sdWatcherManager.waitForPendingSyncs(syncTimeout);
        // Clean up all watchers
        await sdWatcherManager.cleanupAllWatchers();
      }

      // 6. Close database
      if (database) {
        console.log('[App] Closing database...');
        await database.close();
        console.log('[App] Database closed successfully');
      }

      // 7. Release profile lock
      if (profileLock) {
        console.log('[App] Releasing profile lock...');
        await profileLock.release();
        console.log('[App] Profile lock released');
      }

      // 8. Stop CLI server
      if (cliServer) {
        console.log('[App] Stopping CLI server...');
        await cliServer.close();
        console.log('[App] CLI server stopped');
      }

      // 9. Unregister instance from registry
      if (instanceRegistry) {
        console.log('[App] Unregistering instance from registry...');
        await instanceRegistry.unregister();
        console.log('[App] Instance unregistered');
      }

      console.log('[App] Graceful shutdown complete');

      // Now allow the app to quit
      // Use exit() instead of quit() because we already prevented will-quit
      // Calling quit() again would re-trigger will-quit causing recursion
      app.exit(0);
    } catch (error: unknown) {
      console.error('[App] Error during graceful shutdown:', error);
      // Still quit even if cleanup fails
      app.exit(1);
    }
  })();
});
