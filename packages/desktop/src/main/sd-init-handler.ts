/**
 * Storage Directory Initialization Handler
 *
 * Handles the full initialization sequence when a new storage directory is created:
 * structure setup, SD marker, activity dir, StorageManager registration, folder tree loading,
 * watcher setup, and profile presence.
 *
 * Note discovery (loading existing notes/tasks into the DB) runs in the background after
 * the initial sync completes, so the IPC response returns quickly.
 *
 * Extracted from index.ts to reduce god-file complexity.
 */

import { join } from 'path';
import {
  SyncDirectoryStructure,
  SDMarker,
  type SDType,
  type AppendLogManager,
} from '@notecove/shared';
import { dialog, shell } from 'electron';
import type { CRDTManager } from './crdt';
import type { SqliteDatabase } from './database';
import type { SDWatcherManager } from './sd-watcher-manager';
import type { ProfilePresenceManager } from './profile-presence-manager';
import type { NodeFileSystemAdapter } from './storage/node-fs-adapter';
import { safeBroadcast } from './safe-broadcast';
import type { ConfigManager } from './config/manager';
import { detectCloudSync, createDefaultDeps } from './cloud-sync-detector';
import {
  shouldWarnAboutCloudSync,
  recordCloudSyncWarningDismissed,
} from './cloud-sync-warning-state';
import { pinSDOffline } from './cloud-sync-pinner';
import { discoverNewItems } from './note-discovery';
import { mainLogger } from './logger';

/** URL for the "Learn More" button on cloud sync warnings */
const CLOUD_SYNC_LEARN_MORE_URL = 'https://notecove.app/docs/guide/cloud-sync-offline';

/** Dependencies needed to initialize a new storage directory */
interface SDInitDeps {
  database: SqliteDatabase;
  storageManager: AppendLogManager;
  crdtManager: CRDTManager;
  sdWatcherManager: SDWatcherManager;
  fsAdapter: NodeFileSystemAdapter;
  profileId: string;
  instanceId: string;
  currentSDType: SDType;
  sdMarker: SDMarker | null;
  profilePresenceManager: ProfilePresenceManager | null;
  configManager: ConfigManager;
  /**
   * Called after note discovery completes for the new SD.
   * Use this to trigger background embedding indexing.
   */
  onPostDiscovery?: (sdId: string) => Promise<void>;
}

/**
 * Creates a handler function for initializing new storage directories.
 * The returned function is passed to BackupManager and IPCHandlers.
 */
export function createSDInitHandler(
  deps: SDInitDeps
): (sdId: string, sdPath: string) => Promise<void> {
  return async (sdId: string, sdPath: string): Promise<void> => {
    const {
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
      onPostDiscovery,
    } = deps;

    // Helper to broadcast progress to all windows
    const sendProgress = (
      step: number,
      total: number,
      message: string,
      itemCurrent?: number,
      itemTotal?: number
    ) => {
      safeBroadcast('sd:init-progress', { sdId, step, total, message, itemCurrent, itemTotal });
    };

    try {
      mainLogger.info(`[Init] ===== Initializing new SD: ${sdId} at ${sdPath} =====`);

      // 1. Create SD config and initialize structure
      sendProgress(1, 5, 'Creating storage directory structure...');
      mainLogger.info(`[Init] Step 1: Creating SD structure`);
      const sdConfig = { id: sdId, path: sdPath, label: '' };
      const newSdStructure = new SyncDirectoryStructure(fsAdapter, sdConfig);
      await newSdStructure.initialize();
      mainLogger.info(`[Init] Step 1: SD structure created successfully`);

      // Write SD marker file for dev/prod safety (skip in test mode)
      if (!process.env['TEST_STORAGE_DIR'] && sdMarker) {
        await sdMarker.writeSDMarker(sdPath, currentSDType);
        mainLogger.info(`[Init] Step 1.5: SD marker written (${currentSDType})`);
      }

      // 2. Ensure activity directory exists (required for watchers)
      sendProgress(2, 5, 'Setting up activity tracking...');
      const activityDir = join(sdPath, 'activity');
      mainLogger.info(`[Init] Step 2: Creating activity directory at ${activityDir}`);
      await fsAdapter.mkdir(activityDir);
      mainLogger.info(`[Init] Step 2: Activity directory created successfully`);

      // 3. Register with StorageManager
      sendProgress(3, 5, 'Registering storage directory...');
      mainLogger.info(`[Init] Step 3: Registering with StorageManager`);
      storageManager.registerSD(sdId, sdPath);
      mainLogger.info(`[Init] Step 3: Registered with StorageManager`);

      // 4. Load folder tree for this SD and populate DB cache
      sendProgress(4, 5, 'Loading folder structure...');
      mainLogger.info(`[Init] Step 4: Loading folder tree`);
      const folderTree = await crdtManager.loadFolderTree(sdId);
      // Populate DB cache from CRDT (DB-first: renderer reads from DB, not CRDT)
      const allFolders = folderTree.getAllFolders();
      for (const folder of allFolders) {
        await database.upsertFolder(folder);
      }
      mainLogger.info(
        `[Init] Step 4: Folder tree loaded, ${allFolders.length} folders synced to DB`
      );

      // 4.5. Load projects for this SD (Phase 4-bis)
      // This ensures projects are immediately available after SD registration
      mainLogger.info(`[Init] Step 4.5: Loading projects`);
      try {
        await crdtManager.loadProjectsDoc(sdId);
        mainLogger.info(`[Init] Step 4.5: Projects loaded`);
      } catch (error: unknown) {
        mainLogger.error(
          `[Init] Step 4.5: Failed to load projects`,
          error instanceof Error ? error : new Error(String(error))
        );
        // Don't fail the entire SD registration if projects fail to load
      }

      // 4.6. Load smart folders for this SD
      mainLogger.info(`[Init] Step 4.6: Loading smart folders`);
      try {
        await crdtManager.loadSmartFolderDoc(sdId);
        mainLogger.info(`[Init] Step 4.6: Smart folders loaded`);
      } catch (error: unknown) {
        mainLogger.error(
          `[Init] Step 4.6: Failed to load smart folders`,
          error instanceof Error ? error : new Error(String(error))
        );
      }

      // 5. Set up watchers for this SD
      sendProgress(5, 5, 'Setting up file watchers...');
      mainLogger.info(`[Init] Step 5: Setting up watchers`);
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
      // Run initial sync and item discovery in background — non-blocking.
      // Items are imported via activity-log sync (runInitialSync) and then any
      // remaining on-disk items are caught by discoverNewItems.  Both run after
      // the IPC response returns so the UI becomes responsive immediately.
      void sdWatcherResult.runInitialSync().then(async () => {
        mainLogger.info(`[Init] Step 5: Initial sync complete for SD: ${sdId}`);
        // Second pass: pick up any items that exist on disk but were not in the
        // activity log (e.g. pre-activity-log notes) or whose project hadn't synced yet.
        try {
          const discovered = await discoverNewItems(sdId, sdPath, database, crdtManager);
          if (discovered.size > 0) {
            mainLogger.info(
              `[Init] Post-sync discovery found ${discovered.size} item(s) for SD: ${sdId}`
            );
          }
        } catch (err) {
          mainLogger.error(
            `[Init] Post-sync discovery failed for SD: ${sdId}`,
            err instanceof Error ? err : new Error(String(err))
          );
        }
        // Background: index embeddings for all notes in the newly added SD
        if (onPostDiscovery) {
          void onPostDiscovery(sdId).catch((err) => {
            mainLogger.error(
              `[Init] Post-discovery embedding indexing failed for SD: ${sdId}`,
              err instanceof Error ? err : new Error(String(err))
            );
          });
        }
      });
      mainLogger.info(`[Init] Step 5: Watchers set up, initial sync running in background`);

      // 5.5 Write profile presence to the new SD
      if (profilePresenceManager) {
        await profilePresenceManager.writePresence(sdPath);
        mainLogger.info(`[Init] Step 5.5: Profile presence written`);
      }

      // Send completion — note/task discovery runs in background (above), so the
      // IPC response and progress dialog close quickly without blocking on disk I/O.
      safeBroadcast('sd:init-complete', { sdId });

      mainLogger.info(`[Init] ===== Successfully initialized new SD: ${sdId} =====`);

      // Check if the SD lives in a cloud sync folder and warn the user if needed.
      // Run after init-complete so the main window is ready to receive the broadcast.
      checkCloudSyncAndWarn(sdId, sdPath, configManager).catch((err) => {
        mainLogger.error(
          `[Init] Cloud sync check failed for ${sdId}`,
          err instanceof Error ? err : new Error(String(err))
        );
      });
    } catch (error) {
      mainLogger.error(
        `[Init] ERROR initializing new SD ${sdId}`,
        error instanceof Error ? error : new Error(String(error))
      );

      // Send error
      safeBroadcast('sd:init-error', {
        sdId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });

      throw error;
    }
  };
}

/**
 * Checks whether the SD lives in a cloud sync folder and warns the user.
 *
 * - If eviction risk (iCloud + Optimize Mac Storage): shows a native Electron dialog.
 * - Otherwise: broadcasts sd:cloud-sync-warning for the renderer to show a top banner.
 *
 * Skips the warning entirely if the user dismissed it within the last 7 days.
 */
export async function checkCloudSyncAndWarn(
  sdId: string,
  sdPath: string,
  configManager: ConfigManager
): Promise<void> {
  const detection = await detectCloudSync(sdPath, createDefaultDeps());
  if (!detection) return;

  const config = await configManager.load();
  if (!shouldWarnAboutCloudSync(sdId, config.cloudSyncWarnings)) return;

  if (detection.isEvictionRisk) {
    // Native blocking dialog for the high-urgency eviction case
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      title: 'NoteCove Data May Be Removed',
      message: `Your NoteCove data is stored in ${detection.providerName}.`,
      detail:
        '"Optimize Mac Storage" is enabled on your Mac. This setting can silently remove local copies ' +
        'of files, which would prevent NoteCove from reading or syncing your data.\n\n' +
        'We recommend keeping your NoteCove files always available offline.',
      buttons: ['Keep Downloaded', 'Later', 'Learn More'],
      defaultId: 0,
      cancelId: 1,
    });

    if (response === 0) {
      // Keep Downloaded — pin the SD and record dismissal
      await pinSDOffline(sdPath, detection.provider);
      const updated = recordCloudSyncWarningDismissed(sdId, config.cloudSyncWarnings);
      await configManager.set('cloudSyncWarnings', updated);
    } else if (response === 1) {
      // Later — record dismissal (re-show in 7 days)
      const updated = recordCloudSyncWarningDismissed(sdId, config.cloudSyncWarnings);
      await configManager.set('cloudSyncWarnings', updated);
    } else if (response === 2) {
      // Learn More — open docs URL; do NOT record dismissal (show again on next open)
      void shell.openExternal(CLOUD_SYNC_LEARN_MORE_URL);
    }
  } else {
    // Non-urgent: broadcast to renderer for the top-of-window banner
    safeBroadcast('sd:cloud-sync-warning', {
      sdId,
      provider: detection.provider,
      providerName: detection.providerName,
      canAutoPin: detection.canAutoPin,
    });
  }
}
