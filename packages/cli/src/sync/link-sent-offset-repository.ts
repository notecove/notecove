/**
 * `link_sent_offsets` repository.
 *
 * Tracks, per (peer instance, SD, file path), how many physical bytes of that file this
 * side has *confirmed* the peer has already received (i.e. committed only once an `ack`
 * for the sync-batch that sent them comes back — see `SyncAgentBridge.handleSyncRequest`
 * / `handleAck`). This is the outbound counterpart to `link_watermarks`' inbound
 * `activitySeq`/`deletionSeq`: a purely physical-byte progress marker, with no
 * dependency on logical sequence numbers, so it works identically for encrypted and
 * unencrypted SDs and for any append-only file under the SD tree, not just activity
 * logs.
 *
 * Deliberately a separate table/repository from `LinkWatermarkRepository` rather than
 * extra columns on `link_watermarks`: that table is keyed `(peer, sd)` and holds one
 * inbound watermark per pair, whereas this one is keyed `(peer, sd, file path)` — a
 * different and finer grain that would otherwise force every inbound-only reader of
 * `link_watermarks` to filter out unrelated per-file rows.
 */

import type Database from 'better-sqlite3';

interface LinkSentOffsetRow {
  file_path: string;
  bytes_sent: number;
}

export class LinkSentOffsetRepository {
  constructor(
    private readonly db: InstanceType<typeof Database>,
    private readonly now: () => number = () => Date.now()
  ) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS link_sent_offsets (
        peer_instance_id TEXT NOT NULL,
        sd_id            TEXT NOT NULL,
        file_path        TEXT NOT NULL,
        bytes_sent       INTEGER NOT NULL DEFAULT 0,
        updated_at       INTEGER NOT NULL,
        PRIMARY KEY (peer_instance_id, sd_id, file_path)
      );
    `);
  }

  getSentOffset(peerInstanceId: string, sdId: string, filePath: string): number {
    const row = this.db
      .prepare(
        'SELECT bytes_sent FROM link_sent_offsets WHERE peer_instance_id = ? AND sd_id = ? AND file_path = ?'
      )
      .get(peerInstanceId, sdId, filePath) as { bytes_sent: number } | undefined;
    return row?.bytes_sent ?? 0;
  }

  /** All known sent-offsets for a (peer, sd) pair, as `filePath -> bytesSent`. */
  getAllSentOffsets(peerInstanceId: string, sdId: string): Map<string, number> {
    const rows = this.db
      .prepare(
        'SELECT file_path, bytes_sent FROM link_sent_offsets WHERE peer_instance_id = ? AND sd_id = ?'
      )
      .all(peerInstanceId, sdId) as LinkSentOffsetRow[];
    return new Map(rows.map((row) => [row.file_path, row.bytes_sent]));
  }

  upsertSentOffsets(
    peerInstanceId: string,
    sdId: string,
    offsets: ReadonlyMap<string, number>
  ): void {
    const stmt = this.db.prepare(
      `INSERT INTO link_sent_offsets (peer_instance_id, sd_id, file_path, bytes_sent, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (peer_instance_id, sd_id, file_path) DO UPDATE SET
         bytes_sent = excluded.bytes_sent,
         updated_at = excluded.updated_at`
    );
    const now = this.now();
    const txn = this.db.transaction((entries: [string, number][]) => {
      for (const [filePath, bytesSent] of entries) {
        stmt.run(peerInstanceId, sdId, filePath, bytesSent, now);
      }
    });
    txn([...offsets.entries()]);
  }
}
