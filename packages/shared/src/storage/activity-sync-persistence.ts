/**
 * Activity-sync persistence layer.
 *
 * Splits "how much of this activity log have we read" (the watermark) from
 * "which items named by activity lines have we caught up to on disk" (the
 * pending-catchup table). Without this split, a process exit between "read a
 * line" and "CRDT content arrives" would silently lose the item.
 *
 * See Design note [[N:gdbcxfx8nfjqggfwhk2rt9eh90]] for full invariants INV-1..INV-6.
 */

import type { ActivityItemType } from './activity-sync.js';

export interface ActivitySyncWatermark {
  lineCount: number;
  fileSize: number;
}

export interface PendingRowUpsert {
  itemId: string;
  itemType: ActivityItemType;
  sourceInstanceId: string;
  expectedSequence: number;
  expectedProfileSeq: string;
}

export interface PendingItemSyncRow {
  itemId: string;
  itemType: ActivityItemType;
  sourceInstanceId: string;
  expectedSequence: number;
  expectedProfileSeq: string;
  firstSeenTs: number;
  lastAttemptTs: number | null;
  attemptCount: number;
}

/**
 * Atomic storage for activity-sync watermark + pending-catchup rows.
 *
 * Implementations must execute {@link advanceWatermark} as a single SQL
 * transaction: the watermark row and all pending upserts commit or roll back
 * together (INV-3).
 *
 * Implementations must honour the concurrent-bump predicate in
 * {@link removePendingRowIfCaughtUp}: the row is deleted ONLY if its
 * `expected_sequence <= onDiskSequence`. If newer activity has arrived for
 * the same `(item, source)` between the read and the CRDT-catchup callback,
 * the DELETE is a no-op and the row stays (guards INV-5).
 */
export interface ActivitySyncPersistence {
  getWatermark(file: string): ActivitySyncWatermark | undefined;

  advanceWatermark(
    file: string,
    newLineCount: number,
    newFileSize: number,
    pendingRows: PendingRowUpsert[]
  ): void;

  getPendingRows(): PendingItemSyncRow[];

  removePendingRowIfCaughtUp(
    itemId: string,
    sourceInstanceId: string,
    onDiskSequence: number
  ): void;

  bumpAttemptCount(itemId: string, sourceInstanceId: string, nowTs: number): void;

  clearAll(): void;
}

/**
 * In-memory reference implementation. Used by unit tests and property tests.
 * The SQLite-backed implementation in `packages/desktop/src/main/database/`
 * must observe the same invariants.
 */
export class InMemoryActivitySyncPersistence implements ActivitySyncPersistence {
  private watermarks = new Map<string, ActivitySyncWatermark>();
  private pending = new Map<string, PendingItemSyncRow>();
  private now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  private pendingKey(itemId: string, sourceInstanceId: string): string {
    return `${itemId}\u0000${sourceInstanceId}`;
  }

  getWatermark(file: string): ActivitySyncWatermark | undefined {
    const w = this.watermarks.get(file);
    return w ? { ...w } : undefined;
  }

  advanceWatermark(
    file: string,
    newLineCount: number,
    newFileSize: number,
    pendingRows: PendingRowUpsert[]
  ): void {
    const ts = this.now();
    for (const row of pendingRows) {
      const key = this.pendingKey(row.itemId, row.sourceInstanceId);
      const existing = this.pending.get(key);
      if (existing) {
        if (row.expectedSequence > existing.expectedSequence) {
          existing.expectedSequence = row.expectedSequence;
          existing.expectedProfileSeq = row.expectedProfileSeq;
        }
      } else {
        this.pending.set(key, {
          itemId: row.itemId,
          itemType: row.itemType,
          sourceInstanceId: row.sourceInstanceId,
          expectedSequence: row.expectedSequence,
          expectedProfileSeq: row.expectedProfileSeq,
          firstSeenTs: ts,
          lastAttemptTs: null,
          attemptCount: 0,
        });
      }
    }
    this.watermarks.set(file, { lineCount: newLineCount, fileSize: newFileSize });
  }

  getPendingRows(): PendingItemSyncRow[] {
    return Array.from(this.pending.values()).map((r) => ({ ...r }));
  }

  removePendingRowIfCaughtUp(
    itemId: string,
    sourceInstanceId: string,
    onDiskSequence: number
  ): void {
    const key = this.pendingKey(itemId, sourceInstanceId);
    const row = this.pending.get(key);
    if (!row) return;
    if (row.expectedSequence <= onDiskSequence) {
      this.pending.delete(key);
    }
  }

  bumpAttemptCount(itemId: string, sourceInstanceId: string, nowTs: number): void {
    const key = this.pendingKey(itemId, sourceInstanceId);
    const row = this.pending.get(key);
    if (!row) return;
    row.attemptCount += 1;
    row.lastAttemptTs = nowTs;
  }

  clearAll(): void {
    this.watermarks.clear();
    this.pending.clear();
  }
}
