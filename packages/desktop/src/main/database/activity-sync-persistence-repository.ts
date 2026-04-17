/**
 * SQLite-backed ActivitySyncPersistence
 *
 * Implements the ActivitySyncPersistence interface using better-sqlite3's
 * synchronous API so that advanceWatermark() executes as a single atomic
 * transaction — the watermark row and all pending-row upserts commit or roll
 * back together (INV-3).
 *
 * This class is desktop-only. Tests use InMemoryActivitySyncPersistence from
 * packages/shared.
 */

import type BetterSqlite3 from 'better-sqlite3';
import type {
  ActivitySyncPersistence,
  ActivitySyncWatermark,
  PendingItemSyncRow,
  PendingRowUpsert,
} from '@notecove/shared';

export class SqliteActivitySyncPersistence implements ActivitySyncPersistence {
  private readonly stmts: {
    getWatermark: BetterSqlite3.Statement;
    upsertWatermark: BetterSqlite3.Statement;
    upsertPending: BetterSqlite3.Statement;
    getPending: BetterSqlite3.Statement;
    removePending: BetterSqlite3.Statement;
    bumpAttempt: BetterSqlite3.Statement;
    clearWatermarks: BetterSqlite3.Statement;
    clearPending: BetterSqlite3.Statement;
  };

  private readonly advanceWatermarkTx: (
    file: string,
    newLineCount: number,
    newFileSize: number,
    pendingRows: PendingRowUpsert[]
  ) => void;

  constructor(
    db: BetterSqlite3.Database,
    private readonly sdId: string
  ) {
    this.stmts = {
      getWatermark: db.prepare(`
        SELECT line_count, file_size
          FROM activity_sync_watermark
         WHERE sd_id = ? AND file = ?
      `),
      upsertWatermark: db.prepare(`
        INSERT INTO activity_sync_watermark
               (sd_id, file, line_count, file_size, updated_ts)
        VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(sd_id, file) DO UPDATE SET
               line_count = excluded.line_count,
               file_size  = excluded.file_size,
               updated_ts = excluded.updated_ts
      `),
      upsertPending: db.prepare(`
        INSERT INTO pending_item_sync
               (sd_id, item_id, item_type, source_instance_id,
                expected_sequence, expected_profile_seq,
                first_seen_ts, attempt_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0)
            ON CONFLICT(sd_id, item_id, source_instance_id) DO UPDATE SET
               expected_sequence   = MAX(expected_sequence, excluded.expected_sequence),
               expected_profile_seq = CASE
                 WHEN excluded.expected_sequence > expected_sequence
                   THEN excluded.expected_profile_seq
                   ELSE expected_profile_seq
               END
      `),
      getPending: db.prepare(`
        SELECT item_id, item_type, source_instance_id,
               expected_sequence, expected_profile_seq,
               first_seen_ts, last_attempt_ts, attempt_count
          FROM pending_item_sync
         WHERE sd_id = ?
      `),
      removePending: db.prepare(`
        DELETE FROM pending_item_sync
         WHERE sd_id = ?
           AND item_id = ?
           AND source_instance_id = ?
           AND expected_sequence <= ?
      `),
      bumpAttempt: db.prepare(`
        UPDATE pending_item_sync
           SET attempt_count   = attempt_count + 1,
               last_attempt_ts = ?
         WHERE sd_id = ?
           AND item_id = ?
           AND source_instance_id = ?
      `),
      clearWatermarks: db.prepare(`
        DELETE FROM activity_sync_watermark WHERE sd_id = ?
      `),
      clearPending: db.prepare(`
        DELETE FROM pending_item_sync WHERE sd_id = ?
      `),
    };

    // Wrap watermark advance + pending upserts in a single SQL transaction
    // so a crash between them is impossible (INV-3).
    const { upsertWatermark, upsertPending } = this.stmts;
    const sdId_ = sdId;
    this.advanceWatermarkTx = db.transaction(
      (
        file: string,
        newLineCount: number,
        newFileSize: number,
        pendingRows: PendingRowUpsert[]
      ) => {
        const now = Date.now();
        for (const row of pendingRows) {
          upsertPending.run(
            sdId_,
            row.itemId,
            row.itemType,
            row.sourceInstanceId,
            row.expectedSequence,
            row.expectedProfileSeq,
            now
          );
        }
        upsertWatermark.run(sdId_, file, newLineCount, newFileSize, now);
      }
    );
  }

  getWatermark(file: string): ActivitySyncWatermark | undefined {
    const row = this.stmts.getWatermark.get(this.sdId, file) as
      | { line_count: number; file_size: number }
      | undefined;
    if (!row) return undefined;
    return { lineCount: row.line_count, fileSize: row.file_size };
  }

  advanceWatermark(
    file: string,
    newLineCount: number,
    newFileSize: number,
    pendingRows: PendingRowUpsert[]
  ): void {
    this.advanceWatermarkTx(file, newLineCount, newFileSize, pendingRows);
  }

  getPendingRows(): PendingItemSyncRow[] {
    const rows = this.stmts.getPending.all(this.sdId) as Array<{
      item_id: string;
      item_type: string;
      source_instance_id: string;
      expected_sequence: number;
      expected_profile_seq: string;
      first_seen_ts: number;
      last_attempt_ts: number | null;
      attempt_count: number;
    }>;
    return rows.map((r) => ({
      itemId: r.item_id,
      itemType: r.item_type as PendingItemSyncRow['itemType'],
      sourceInstanceId: r.source_instance_id,
      expectedSequence: r.expected_sequence,
      expectedProfileSeq: r.expected_profile_seq,
      firstSeenTs: r.first_seen_ts,
      lastAttemptTs: r.last_attempt_ts,
      attemptCount: r.attempt_count,
    }));
  }

  removePendingRowIfCaughtUp(
    itemId: string,
    sourceInstanceId: string,
    onDiskSequence: number
  ): void {
    this.stmts.removePending.run(this.sdId, itemId, sourceInstanceId, onDiskSequence);
  }

  bumpAttemptCount(itemId: string, sourceInstanceId: string, nowTs: number): void {
    this.stmts.bumpAttempt.run(nowTs, this.sdId, itemId, sourceInstanceId);
  }

  clearAll(): void {
    this.stmts.clearWatermarks.run(this.sdId);
    this.stmts.clearPending.run(this.sdId);
  }
}
