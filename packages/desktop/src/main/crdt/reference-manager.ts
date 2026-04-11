/**
 * Reference Manager
 *
 * Manages per-item ReferenceDoc CRDT documents for a Storage Directory.
 * Follows the same delegated-manager pattern as SmartFolderManager but
 * for non-singleton (per-item, sharded) reference CRDTs.
 *
 * Storage: {SD}/references/{a}/{b}/{referenceId}/logs/
 */

import * as Y from 'yjs';
import { ReferenceDoc } from '@notecove/shared';
import type { UpdateOrigin } from '@shared/crdt';
import type { AppendLogManager, ActivityLogger } from '@shared/storage';
import type { SqliteDatabase } from '../database/database';
import type { ReferenceCache } from '../database/reference-repository';

export class ReferenceManager {
  /** In-memory loaded reference docs: referenceId → ReferenceDoc */
  private referenceDocs = new Map<string, { doc: ReferenceDoc; sdId: string }>();

  constructor(
    private storageManager: AppendLogManager,
    private database: SqliteDatabase | undefined,
    private getActivityLogger: (sdId: string) => ActivityLogger | undefined
  ) {}

  // =========================================================================
  // Public API
  // =========================================================================

  /**
   * Load a ReferenceDoc into memory (or return cached).
   * After loading, syncs the record to the SQLite cache.
   */
  async loadReference(sdId: string, referenceId: string): Promise<ReferenceDoc> {
    const existing = this.referenceDocs.get(referenceId);
    if (existing) {
      return existing.doc;
    }

    const refDoc = new ReferenceDoc();

    // Register update listener before loading to capture initial state
    refDoc.doc.on('update', (update: Uint8Array, origin: UpdateOrigin) => {
      this.handleUpdate(sdId, referenceId, refDoc, update, origin).catch((err: Error) => {
        console.error(`[ReferenceManager] Failed to handle update for ${referenceId}:`, err);
      });
    });

    this.referenceDocs.set(referenceId, { doc: refDoc, sdId });

    // Load from disk
    await this.loadFromDisk(sdId, referenceId, refDoc);

    // Sync to SQLite cache
    await this.syncToCache(sdId, referenceId, refDoc);

    return refDoc;
  }

  /**
   * Reload a ReferenceDoc from disk (for cross-instance sync).
   * Merges new state into existing in-memory doc.
   */
  async reloadReference(sdId: string, referenceId: string): Promise<void> {
    const entry = this.referenceDocs.get(referenceId);
    if (!entry) {
      // Not loaded — load fresh
      await this.loadReference(sdId, referenceId);
      return;
    }

    const { doc: refDoc } = entry;

    try {
      const loadResult = await this.storageManager.loadReference(sdId, referenceId);
      Y.applyUpdate(refDoc.doc, Y.encodeStateAsUpdate(loadResult.doc), 'reload');
      loadResult.doc.destroy();

      // Sync to SQLite cache
      await this.syncToCache(sdId, referenceId, refDoc);
    } catch (error) {
      console.error(`[ReferenceManager] Failed to reload reference ${referenceId}:`, error);
      throw error;
    }
  }

  /**
   * Get a loaded ReferenceDoc (or undefined if not loaded).
   */
  getReferenceDoc(referenceId: string): ReferenceDoc | undefined {
    return this.referenceDocs.get(referenceId)?.doc;
  }

  /**
   * Unload a reference from memory.
   */
  unloadReference(referenceId: string): void {
    const entry = this.referenceDocs.get(referenceId);
    if (entry) {
      entry.doc.destroy();
      this.referenceDocs.delete(referenceId);
    }
  }

  /**
   * Remove all references for an SD from memory.
   */
  removeSD(sdId: string): void {
    for (const [referenceId, entry] of this.referenceDocs.entries()) {
      if (entry.sdId === sdId) {
        entry.doc.destroy();
        this.referenceDocs.delete(referenceId);
      }
    }
  }

  /**
   * Destroy all docs and clean up resources.
   */
  destroy(): void {
    for (const entry of this.referenceDocs.values()) {
      entry.doc.destroy();
    }
    this.referenceDocs.clear();
  }

  // =========================================================================
  // Private helpers
  // =========================================================================

  private async loadFromDisk(
    sdId: string,
    referenceId: string,
    refDoc: ReferenceDoc
  ): Promise<void> {
    try {
      const loadResult = await this.storageManager.loadReference(sdId, referenceId);
      Y.applyUpdate(refDoc.doc, Y.encodeStateAsUpdate(loadResult.doc), 'load');
      loadResult.doc.destroy();
    } catch {
      // Reference may not exist on disk yet (new reference not yet persisted)
      console.log(
        `[ReferenceManager] No data on disk for reference ${referenceId} in SD ${sdId} (new reference)`
      );
    }
  }

  private async handleUpdate(
    sdId: string,
    referenceId: string,
    refDoc: ReferenceDoc,
    update: Uint8Array,
    origin: UpdateOrigin
  ): Promise<void> {
    // Don't persist updates from loading or reloading (already on disk)
    if (origin === 'load' || origin === 'reload') {
      return;
    }

    // Write update to disk
    const result = await this.storageManager.writeReferenceUpdate(sdId, referenceId, update);

    // Record activity for cross-instance sync
    const activityLogger = this.getActivityLogger(sdId);
    if (activityLogger) {
      try {
        await activityLogger.recordActivity('reference', referenceId, result.sequence);
      } catch (error) {
        console.error(
          `[ReferenceManager] Failed to record activity for reference ${referenceId}:`,
          error
        );
      }
    }

    // Sync to SQLite cache
    await this.syncToCache(sdId, referenceId, refDoc);
  }

  /**
   * Sync a single reference from CRDT to SQLite cache.
   */
  private async syncToCache(
    _sdId: string,
    referenceId: string,
    refDoc: ReferenceDoc
  ): Promise<void> {
    if (!this.database) {
      return;
    }

    const record = refDoc.getRecord();
    if (!record) {
      return;
    }

    try {
      const cacheEntry: ReferenceCache = {
        id: record.id,
        sdId: record.sdId,
        citekey: record.citekey,
        title: record.title,
        authorsJson: JSON.stringify(record.authors),
        year: record.year,
        abstract: record.abstract,
        journal: record.journal,
        doi: record.doi,
        url: record.url,
        type: record.type,
        tagsJson: JSON.stringify(record.tags),
        sourceFile: record.sourceFile,
        created: record.created,
        modified: record.modified,
        deleted: record.deleted,
      };

      await this.database.getReferenceRepository().upsertReference(cacheEntry);
    } catch (error) {
      console.error(`[ReferenceManager] Failed to sync reference ${referenceId} to cache:`, error);
    }
  }
}
