/**
 * Smart Folder Manager
 *
 * Manages SmartFolderDoc CRDT documents for storage directories.
 * Follows the same pattern as FolderTreeManager and ProjectsManager:
 * - Load/cache SmartFolderDoc per SD
 * - Register update listener for disk persistence + activity logging
 * - Sync CRDT state to SQLite cache on load/reload/update
 * - Reload from disk for cross-instance sync
 */

import * as Y from 'yjs';
import { SmartFolderDoc } from '@notecove/shared';
import type { UpdateOrigin } from '@shared/crdt';
import type { AppendLogManager, ActivityLogger } from '@shared/storage';
import type { SqliteDatabase } from '../database/database';

export class SmartFolderManager {
  private smartFolderDocs = new Map<string, SmartFolderDoc>();
  // Operation queues for serializing reloads per SD
  private reloadQueues = new Map<string, Promise<void>>();
  // Tracks the in-flight fire-and-forget disk write triggered by the doc's
  // 'update' listener, per SD, so callers can await it via flushPendingWrite().
  private pendingWrites = new Map<string, Promise<void>>();

  constructor(
    private storageManager: AppendLogManager,
    private database: SqliteDatabase | undefined,
    private getActivityLogger: (sdId: string) => ActivityLogger | undefined,
    private onIntegrityViolation?: (sdId: string, details: string) => void
  ) {}

  /**
   * Load SmartFolderDoc for an SD (async - waits for data to load from disk).
   * Returns cached doc if already loaded.
   */
  async loadSmartFolderDoc(sdId: string): Promise<SmartFolderDoc> {
    const existing = this.smartFolderDocs.get(sdId);
    if (existing) {
      return existing;
    }

    // Create new SmartFolderDoc
    const sfDoc = new SmartFolderDoc(sdId);

    // Set up update listener to write changes to disk. This is fire-and-forget
    // from Yjs's perspective, but we capture the promise so callers that need the
    // write to actually land on disk before resolving (e.g. IPC handlers) can
    // await it via flushPendingWrite().
    sfDoc.doc.on('update', (update: Uint8Array, origin: UpdateOrigin) => {
      const writeComplete = this.handleUpdate(sdId, update, origin).catch((error: Error) => {
        console.error(`Failed to handle smart folder update for ${sdId}:`, error);
      });
      this.pendingWrites.set(sdId, writeComplete);
    });

    this.smartFolderDocs.set(sdId, sfDoc);

    // Load updates from disk
    await this.loadFromDisk(sdId, sfDoc);

    // Sync to SQLite cache
    await this.syncToCache(sdId);

    return sfDoc;
  }

  /**
   * Reload SmartFolderDoc from disk (for cross-instance sync).
   * Merges new state into existing in-memory doc.
   */
  async reloadSmartFolderDoc(sdId: string): Promise<void> {
    // Serialize reloads for this SD
    const existingReload = this.reloadQueues.get(sdId);
    if (existingReload) {
      console.log(
        `[SmartFolderManager] reloadSmartFolderDoc for ${sdId} - waiting for in-progress reload`
      );
      await existingReload;
      console.log(
        `[SmartFolderManager] reloadSmartFolderDoc for ${sdId} - previous reload completed, skipping duplicate`
      );
      return;
    }

    const reloadPromise = (async () => {
      try {
        // Ensure doc is loaded
        const sfDoc = await this.loadSmartFolderDoc(sdId);

        // Load latest state from disk
        const loadResult = await this.storageManager.loadSmartFolders(sdId);

        // Merge with existing state using 'reload' origin (skips persistence)
        Y.applyUpdate(sfDoc.doc, Y.encodeStateAsUpdate(loadResult.doc), 'reload');
        loadResult.doc.destroy();

        console.log(`[SmartFolderManager] Reloaded smart folders for SD ${sdId}`);

        // Sync to SQLite cache
        await this.syncToCache(sdId);
      } catch (error) {
        console.error(`[SmartFolderManager] Failed to reload smart folders for ${sdId}:`, error);
        throw error;
      } finally {
        this.reloadQueues.delete(sdId);
      }
    })();

    this.reloadQueues.set(sdId, reloadPromise);
    await reloadPromise;
  }

  /**
   * Get loaded SmartFolderDoc for an SD.
   */
  getSmartFolderDoc(sdId: string): SmartFolderDoc | undefined {
    return this.smartFolderDocs.get(sdId);
  }

  /**
   * Force sync of SmartFolderDoc CRDT to SQLite cache.
   * Also flushes the pending disk write first, so callers that await this
   * after a mutation are guaranteed the CRDT log write has landed too.
   */
  async syncSmartFoldersToCache(sdId: string): Promise<void> {
    await this.flushPendingWrite(sdId);
    return this.syncToCache(sdId);
  }

  /**
   * Wait for the most recently triggered disk write for this SD to finish.
   * The doc's 'update' listener persists fire-and-forget; callers that mutate
   * smart folders and need the write to survive a crash/restart before
   * resolving (e.g. IPC handlers) must await this afterward.
   */
  async flushPendingWrite(sdId: string): Promise<void> {
    await this.pendingWrites.get(sdId);
  }

  /**
   * Remove a specific SD's smart folder doc from the in-memory cache.
   * Called when an SD is deleted to prevent in-flight loads from writing back.
   */
  removeSmartFolderDoc(sdId: string): void {
    const sfDoc = this.smartFolderDocs.get(sdId);
    if (sfDoc) {
      sfDoc.destroy();
      this.smartFolderDocs.delete(sdId);
      this.reloadQueues.delete(sdId);
      this.pendingWrites.delete(sdId);
      console.log(`[SmartFolderManager] Removed smart folder doc for SD: ${sdId}`);
    }
  }

  /**
   * Destroy all docs and clean up resources.
   */
  destroy(): void {
    for (const sfDoc of this.smartFolderDocs.values()) {
      sfDoc.destroy();
    }
    this.smartFolderDocs.clear();
    this.pendingWrites.clear();
  }

  // =========================================================================
  // Private helpers
  // =========================================================================

  /**
   * Load SmartFolderDoc updates from disk.
   */
  private async loadFromDisk(sdId: string, sfDoc: SmartFolderDoc): Promise<void> {
    try {
      const loadResult = await this.storageManager.loadSmartFolders(sdId);

      // Apply loaded state with 'load' origin to prevent triggering persistence
      Y.applyUpdate(sfDoc.doc, Y.encodeStateAsUpdate(loadResult.doc), 'load');
      loadResult.doc.destroy();
    } catch (error) {
      console.error(`Failed to load smart folder updates for ${sdId}:`, error);
    }
  }

  /**
   * Handle SmartFolderDoc update by writing to disk and recording activity.
   */
  private async handleUpdate(
    sdId: string,
    update: Uint8Array,
    origin: UpdateOrigin
  ): Promise<void> {
    // Don't persist updates from loading or reloading (already on disk)
    if (origin === 'load' || origin === 'reload') {
      return;
    }

    // Write-ahead validation: refuse to persist if entry count has dropped
    const sfDoc = this.smartFolderDocs.get(sdId);
    if (sfDoc?.hasEntryCountViolation()) {
      const details =
        `Smart folder entry count ${sfDoc.getEntryCount()} is below high-water mark ` +
        `${sfDoc.getEntryCountHighWaterMark()}. Refusing to persist to prevent data loss.`;
      console.error(`[CRDT-INTEGRITY] SmartFolderManager (SD: ${sdId}): ${details}`);
      this.onIntegrityViolation?.(sdId, details);
      return;
    }

    // Write update to disk
    const sequence = await this.storageManager.writeSmartFolderUpdate(sdId, update);

    // Record activity for cross-instance sync
    // Smart folders use '0' as itemId since there's one doc per SD (singleton pattern)
    const activityLogger = this.getActivityLogger(sdId);
    if (activityLogger) {
      try {
        console.log(
          `[SmartFolderManager] Recording activity for virtual-folder in SD ${sdId} (sequence: ${sequence})`
        );
        await activityLogger.recordActivity('virtual-folder', '0', sequence);
      } catch (error) {
        console.error(
          `[SmartFolderManager] Failed to record activity for virtual-folder in SD ${sdId}:`,
          error
        );
      }
    }

    // Sync to SQLite cache
    await this.syncToCache(sdId);
  }

  /**
   * Sync all smart folders from CRDT to SQLite cache.
   */
  private async syncToCache(sdId: string): Promise<void> {
    const sfDoc = this.smartFolderDocs.get(sdId);
    if (!sfDoc || !this.database) {
      return;
    }

    try {
      const folders = sfDoc.getAllFolders();
      const repo = this.database.getSmartFolderRepository();

      for (const folder of folders) {
        await repo.syncFromCRDT({
          id: folder.id,
          sdId: folder.sdId,
          name: folder.name,
          icon: folder.icon,
          filter: folder.filter as unknown as Record<string, unknown>,
          sort: folder.sort as unknown as Record<string, unknown>,
          created: folder.created,
          modified: folder.modified,
          deleted: folder.deleted,
          order: folder.order,
        });
      }
    } catch (error) {
      console.error(`Failed to sync smart folders to cache for ${sdId}:`, error);
    }
  }
}
