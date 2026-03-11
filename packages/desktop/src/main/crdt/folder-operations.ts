/**
 * Folder Tree Operations
 *
 * Manages folder tree CRDT documents for storage directories.
 * Extracted from CRDTManagerImpl for modularity.
 */

import * as Y from 'yjs';
import { FolderTreeDoc, type UpdateOrigin } from '@shared/crdt';
import type { AppendLogManager, ActivityLogger } from '@shared/storage';

export class FolderTreeManager {
  private folderTrees = new Map<string, FolderTreeDoc>();
  // Operation queues for serializing folder tree reloads per SD
  // Prevents concurrent reloads from interfering with each other
  private folderReloadQueues = new Map<string, Promise<void>>();

  constructor(
    private storageManager: AppendLogManager,
    private getActivityLogger: (sdId: string) => ActivityLogger | undefined,
    private onIntegrityViolation?: (sdId: string, details: string) => void
  ) {}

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

    // Set up update listener to write changes to disk
    folderTree.doc.on('update', (update: Uint8Array, origin: UpdateOrigin) => {
      this.handleFolderUpdate(sdId, update, origin).catch((error: Error) => {
        console.error(`Failed to handle folder update for ${sdId}:`, error);
      });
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
  private async loadFolderTreeUpdates(sdId: string, folderTree: FolderTreeDoc): Promise<void> {
    try {
      // Load from storage (handles snapshots, logs, DB cache automatically)
      const loadResult = await this.storageManager.loadFolderTree(sdId);

      // Apply loaded state with 'load' origin to prevent triggering persistence
      Y.applyUpdate(folderTree.doc, Y.encodeStateAsUpdate(loadResult.doc), 'load');
      loadResult.doc.destroy();
    } catch (error) {
      console.error(`Failed to load folder tree updates for ${sdId}:`, error);
      // On error, folder tree will be empty - user can create folders as needed
    }
  }

  /**
   * Handle folder tree update by writing to disk
   */
  private async handleFolderUpdate(
    sdId: string,
    update: Uint8Array,
    origin: UpdateOrigin
  ): Promise<void> {
    // Don't persist updates that originated from loading (would create duplicate files)
    if (origin === 'load') {
      return;
    }

    // Write-ahead validation: refuse to persist if entry count has dropped
    const folderTree = this.folderTrees.get(sdId);
    if (folderTree?.hasEntryCountViolation()) {
      const details =
        `Folder entry count ${folderTree.getEntryCount()} is below high-water mark ` +
        `${folderTree.getEntryCountHighWaterMark()}. Refusing to persist to prevent data loss.`;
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
      console.log(`[FolderTreeManager] Removed folder tree for SD: ${sdId}`);
    }
  }

  /**
   * Destroy all folder trees and clean up resources
   */
  destroy(): void {
    for (const folderTree of this.folderTrees.values()) {
      folderTree.destroy();
    }
    this.folderTrees.clear();
  }
}
