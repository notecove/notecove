/**
 * Storage Directory Initialization Handler
 *
 * Handles the full initialization sequence when a new storage directory is created:
 * structure setup, SD marker, activity dir, StorageManager registration, folder tree loading,
 * watcher setup, profile presence, and existing note scanning.
 *
 * Extracted from index.ts to reduce god-file complexity.
 */

import { join } from 'path';
import {
  SyncDirectoryStructure,
  extractTitleFromDoc,
  extractTextAndSnippet,
  extractTags,
  resolveLinks,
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

/** URL for the "Learn More" button on cloud sync warnings */
const CLOUD_SYNC_LEARN_MORE_URL = 'https://notecove.app/docs/guide/cloud-sync-offline';

/** Dependencies needed to initialize a new storage directory */
export interface SDInitDeps {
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
      console.log(`[Init] ===== Initializing new SD: ${sdId} at ${sdPath} =====`);

      // 1. Create SD config and initialize structure
      sendProgress(1, 8, 'Creating storage directory structure...');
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
      sendProgress(2, 8, 'Setting up activity tracking...');
      const activityDir = join(sdPath, 'activity');
      console.log(`[Init] Step 2: Creating activity directory at ${activityDir}`);
      await fsAdapter.mkdir(activityDir);
      console.log(`[Init] Step 2: Activity directory created successfully`);

      // 3. Register with StorageManager
      sendProgress(3, 8, 'Registering storage directory...');
      console.log(`[Init] Step 3: Registering with StorageManager`);
      storageManager.registerSD(sdId, sdPath);
      console.log(`[Init] Step 3: Registered with StorageManager`);

      // 4. Load folder tree for this SD and populate DB cache
      sendProgress(4, 8, 'Loading folder structure...');
      console.log(`[Init] Step 4: Loading folder tree`);
      const folderTree = await crdtManager.loadFolderTree(sdId);
      // Populate DB cache from CRDT (DB-first: renderer reads from DB, not CRDT)
      const allFolders = folderTree.getAllFolders();
      for (const folder of allFolders) {
        await database.upsertFolder(folder);
      }
      console.log(`[Init] Step 4: Folder tree loaded, ${allFolders.length} folders synced to DB`);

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
      sendProgress(5, 8, 'Setting up file watchers...');
      console.log(`[Init] Step 5: Setting up watchers`);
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
      // Sub-phases: scanning → loading (with per-item progress) → indexing
      console.log(`[Init] Step 6: Scanning for existing notes`);
      try {
        // 6a. Scan: discover all notes on disk
        // listNotes() traverses the sharded directory structure — can take a moment on large SDs
        sendProgress(6, 8, 'Scanning storage for notes...');

        const noteDirectories = await newSdStructure.listNotes();
        let loadedCount = 0;

        // Filter out system/junk files — accept any alphanumeric ID format
        // (UUIDs, CUIDs, base32 IDs, etc.)
        const isValidNoteId = (id: string): boolean => {
          return (
            !id.startsWith('.') &&
            id.length > 0 &&
            id !== 'undefined' &&
            id !== 'Icon' &&
            !id.includes('\r') &&
            id !== 'desktop.ini' &&
            id !== 'Thumbs.db' &&
            !/\s\(\d+\)$/.test(id)
          );
        };

        const validNoteIds = noteDirectories.filter(isValidNoteId);
        const totalNotes = validNoteIds.length;

        console.log(`[Init] Step 6a: Found ${totalNotes} notes on disk`);
        sendProgress(6, 8, `Found ${totalNotes} notes`);

        // 6b. Load: import each note into database with per-item progress
        sendProgress(7, 8, 'Loading notes...', 0, totalNotes);

        for (let i = 0; i < validNoteIds.length; i++) {
          const noteId = validNoteIds[i] as string;

          // Emit per-item progress frequently for responsive UI
          if (i % 5 === 0 || i === validNoteIds.length - 1) {
            sendProgress(7, 8, 'Loading notes...', i + 1, totalNotes);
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

        // 6c. Done
        sendProgress(8, 8, `Loaded ${loadedCount} notes`);
        console.log(`[Init] Step 6: Loaded ${loadedCount} existing notes from disk`);
      } catch (error) {
        console.error(`[Init] Failed to scan for existing notes:`, error);
      }

      // Send completion
      safeBroadcast('sd:init-complete', { sdId });

      console.log(`[Init] ===== Successfully initialized new SD: ${sdId} =====`);

      // Check if the SD lives in a cloud sync folder and warn the user if needed.
      // Run after init-complete so the main window is ready to receive the broadcast.
      checkCloudSyncAndWarn(sdId, sdPath, configManager).catch((err) => {
        console.error(`[Init] Cloud sync check failed for ${sdId}:`, err);
      });
    } catch (error) {
      console.error(`[Init] ERROR initializing new SD ${sdId}:`, error);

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
