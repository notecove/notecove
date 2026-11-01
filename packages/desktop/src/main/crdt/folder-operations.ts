/**
 * Folder Tree Operations
 *
 * Manages folder tree CRDT documents for storage directories.
 * Extracted from CRDTManagerImpl for modularity.
 */

import * as Y from 'yjs';
import { FolderTreeDoc, type UpdateOrigin } from '@shared/crdt';
import type { AppendLogManager, ActivityLogger } from '@shared/storage';
import type { PeerPendingUpdatesRepository } from '../database/peer-pending-updates-repository';
// Retry schedule: 1s, 2s, 4s (3 attempts with exponential backoff)
const RETRY_DELAYS_MS = [1000, 2000, 4000];

export class FolderTreeManager {
  private folderTrees = new Map<string, FolderTreeDoc>();
  // Operation queues for serializing folder tree reloads per SD
  // Prevents concurrent reloads from interfering with each other
  private folderReloadQueues = new Map<string, Promise<void>>();
  // Tracks the in-flight fire-and-forget disk write triggered by the doc's
  // 'update' listener, per SD, so callers can await it via flushPendingWrite().
  private pendingWrites = new Map<string, Promise<void>>();
  // Pending retry timers (for cleanup on destroy)
  private retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private peerPendingUpdatesRepo?: PeerPendingUpdatesRepository;

  constructor(
    private storageManager: AppendLogManager,
    private getActivityLogger: (sdId: string) => ActivityLogger | undefined,
    private onIntegrityViolation?: (sdId: string, details: string) => void
  ) {}

  setPeerPendingUpdatesRepository(repo: PeerPendingUpdatesRepository): void {
    this.peerPendingUpdatesRepo = repo;
  }

  /**
   * Load folder tree for an SD (async - waits for data to load from disk)
   */
  async loadFolderTree(sdId: string): Promise<FolderTreeDoc> {
    const existing = this.folderTrees.get(sdId);
    if (existing) {
      return existing;
    }

    // Create new FolderTreeDoc
    const folderTree = new FolderTreeDoc(sdId);

    // Set up update listener to write changes to disk. This is fire-and-forget
    // from Yjs's perspective, but we capture the promise so callers that need the
    // write to actually land on disk before resolving (e.g. IPC handlers) can
    // await it via flushPendingWrite().
    folderTree.doc.on('update', (update: Uint8Array, origin: UpdateOrigin) => {
      const writeComplete = this.handleFolderUpdate(sdId, update, origin).catch((error: Error) => {
        console.error(`Failed to handle folder update for ${sdId}:`, error);
      });
      this.pendingWrites.set(sdId, writeComplete);
    });

    this.folderTrees.set(sdId, folderTree);

    // Load updates from disk and wait for completion before returning
    // This ensures the folder tree is fully populated when returned to the caller
    await this.loadFolderTreeUpdates(sdId, folderTree);

    return folderTree;
  }

  /**
   * Reload folder tree from disk (for cross-instance sync)
   *
   * Unlike loadFolderTree(), this forces a reload even if the folder tree
   * is already loaded in memory. Used by activity sync to merge updates
   * from other instances.
   */
  async reloadFolderTree(sdId: string): Promise<void> {
    // Serialize reloads for this SD - wait for any in-progress reload to complete first
    const existingReload = this.folderReloadQueues.get(sdId);
    if (existingReload) {
      console.log(
        `[FolderTreeManager] reloadFolderTree called for ${sdId} - waiting for in-progress reload`
      );
      await existingReload;
      console.log(
        `[FolderTreeManager] reloadFolderTree for ${sdId} - previous reload completed, skipping duplicate`
      );
      return;
    }

    console.log(`[FolderTreeManager] reloadFolderTree called for ${sdId}`);

    // Create a promise for this reload operation
    const reloadPromise = (async () => {
      try {
        // Ensure folder tree exists in memory
        const folderTree = await this.loadFolderTree(sdId);
        const foldersBeforeReload = folderTree.getAllFolders().length;
        console.log(
          `[FolderTreeManager] Folder tree has ${foldersBeforeReload} folders before reload`
        );

        // Load latest state from disk
        const loadResult = await this.storageManager.loadFolderTree(sdId);

        // Create a temporary FolderTreeDoc to inspect what's on disk
        const tempDoc = FolderTreeDoc.fromUpdate(sdId, Y.encodeStateAsUpdate(loadResult.doc));
        const foldersOnDisk = tempDoc.getAllFolders().length;
        console.log(`[FolderTreeManager] Loaded ${foldersOnDisk} folders from disk`);
        tempDoc.destroy();

        // Merge with existing state using Y.applyUpdate with 'load' origin
        // This will merge any new folders/changes from other instances
        Y.applyUpdate(folderTree.doc, Y.encodeStateAsUpdate(loadResult.doc), 'load');

        // Clean up peer_pending_updates rows now covered by the delivered SD file
        if (this.peerPendingUpdatesRepo) {
          const myInstanceId = this.storageManager.getInstanceId();
          for (const [instanceId, entry] of Object.entries(loadResult.vectorClock)) {
            if (instanceId !== myInstanceId) {
              await this.peerPendingUpdatesRepo
                .deleteUpToSequence(sdId, 'folder', instanceId, entry.sequence)
                .catch((err: Error) => {
                  console.warn(
                    `[FolderTreeManager] Failed to clean peer_pending_updates for ${sdId}/${instanceId}:`,
                    String(err)
                  );
                });
            }
          }
        }

        loadResult.doc.destroy();

        const foldersAfterReload = folderTree.getAllFolders().length;
        console.log(
          `[FolderTreeManager] Folder tree has ${foldersAfterReload} folders after reload`
        );
        console.log(`[FolderTreeManager] Successfully reloaded folder tree for ${sdId}`);
      } catch (error) {
        console.error(`[FolderTreeManager] Failed to reload folder tree for ${sdId}:`, error);
        throw error;
      } finally {
        // Remove from queue when done
        this.folderReloadQueues.delete(sdId);
      }
    })();

    // Store the promise
    this.folderReloadQueues.set(sdId, reloadPromise);

    // Wait for completion
    await reloadPromise;
  }

  /**
   * Load folder tree updates from disk
   */
  private async loadFolderTreeUpdates(
    sdId: string,
    folderTree: FolderTreeDoc,
    retryAttempt = 0
  ): Promise<void> {
    try {
      // Load from storage (handles snapshots, logs, DB cache automatically)
      const loadResult = await this.storageManager.loadFolderTree(sdId);

      // Apply loaded state with 'load' origin to prevent triggering persistence
      Y.applyUpdate(folderTree.doc, Y.encodeStateAsUpdate(loadResult.doc), 'load');
      loadResult.doc.destroy();
    } catch (error) {
      console.error(`Failed to load folder tree updates for ${sdId}:`, error);
      // Per Storage Tenets: never permanently give up. Schedule retries.
      this.scheduleRetry(sdId, folderTree, retryAttempt);
    }
  }

  /**
   * Schedule a retry of folder tree loading with exponential backoff.
   * Per Storage Tenet 10: never permanently give up.
   */
  private scheduleRetry(sdId: string, folderTree: FolderTreeDoc, attempt: number): void {
    if (attempt >= RETRY_DELAYS_MS.length) {
      console.error(
        `[FolderTreeManager] All ${RETRY_DELAYS_MS.length} retry attempts exhausted for ${sdId}. ` +
          `Folder tree will remain empty until next app restart or manual reload.`
      );
      return;
    }

    const delayMs = RETRY_DELAYS_MS[attempt]!;
    console.log(
      `[FolderTreeManager] Scheduling retry ${attempt + 1}/${RETRY_DELAYS_MS.length} for ${sdId} in ${delayMs}ms`
    );

    const timer = setTimeout(() => {
      this.retryTimers.delete(sdId);
      // Only retry if the folder tree is still empty (no folders loaded by other means)
      if (folderTree.getAllFolders().length === 0) {
        this.loadFolderTreeUpdates(sdId, folderTree, attempt + 1).catch(() => {
          // loadFolderTreeUpdates handles its own errors and will schedule the next retry
        });
      }
    }, delayMs);

    // Clear any existing timer for this SD
    const existing = this.retryTimers.get(sdId);
    if (existing) clearTimeout(existing);
    this.retryTimers.set(sdId, timer);
  }

  /**
   * Handle folder tree update by writing to disk
   */
  private async handleFolderUpdate(
    sdId: string,
    update: Uint8Array,
    origin: UpdateOrigin
  ): Promise<void> {
    // Don't persist updates that originated from loading or from peer MPC transport
    if (origin === 'load' || origin === 'peer') {
      return;
    }

    // Write-ahead validation: refuse to persist if entry count has dropped
    const folderTree = this.folderTrees.get(sdId);
    if (folderTree?.hasEntryCountViolation()) {
      const currentCount = folderTree.getEntryCount();
      const highWaterMark = folderTree.getEntryCountHighWaterMark();
      const details =
        `Folder entry count ${currentCount} is below high-water mark ` +
        `${highWaterMark}. Refusing to persist to prevent data loss.`;
      console.error(`[CRDT-INTEGRITY] FolderTreeManager (SD: ${sdId}): ${details}`);
      this.onIntegrityViolation?.(sdId, details);
      return;
    }

    // Write update to disk
    const sequence = await this.storageManager.writeFolderUpdate(sdId, update);

    // Record activity for cross-instance sync (Phase 4: activity log format)
    // Folders use '0' as itemId since there's only one folder tree per SD
    const activityLogger = this.getActivityLogger(sdId);
    if (activityLogger) {
      try {
        console.log(
          `[FolderTreeManager] Recording activity for folder tree in SD ${sdId} (sequence: ${sequence})`
        );
        await activityLogger.recordActivity('folder', '0', sequence);
      } catch (error) {
        // Don't let activity logging errors break the update
        console.error(
          `[FolderTreeManager] Failed to record activity for folder tree in SD ${sdId}:`,
          error
        );
      }
    }
  }

  /**
   * Get loaded folder tree
   */
  getFolderTree(sdId: string): FolderTreeDoc | undefined {
    return this.folderTrees.get(sdId);
  }

  /**
   * Wait for the most recently triggered disk write for this SD to finish.
   * The doc's 'update' listener persists fire-and-forget; callers that mutate
   * the folder tree and need the write to survive a crash/restart before
   * resolving (e.g. IPC handlers) must await this afterward.
   */
  async flushPendingWrite(sdId: string): Promise<void> {
    await this.pendingWrites.get(sdId);
  }

  /**
   * Remove a specific SD's folder tree from the cache.
   * Called when an SD is deleted so that re-adding the same SD
   * will reload from disk instead of returning a stale cached doc.
   */
  removeFolderTree(sdId: string): void {
    const folderTree = this.folderTrees.get(sdId);
    if (folderTree) {
      folderTree.destroy();
      this.folderTrees.delete(sdId);
      this.folderReloadQueues.delete(sdId);
      this.pendingWrites.delete(sdId);
      const timer = this.retryTimers.get(sdId);
      if (timer) {
        clearTimeout(timer);
        this.retryTimers.delete(sdId);
      }
      console.log(`[FolderTreeManager] Removed folder tree for SD: ${sdId}`);
    }
  }

  /**
   * Destroy all folder trees and clean up resources
   */
  destroy(): void {
    for (const timer of this.retryTimers.values()) {
      clearTimeout(timer);
    }
    this.retryTimers.clear();
    for (const folderTree of this.folderTrees.values()) {
      folderTree.destroy();
    }
    this.folderTrees.clear();
    this.pendingWrites.clear();
  }
}
