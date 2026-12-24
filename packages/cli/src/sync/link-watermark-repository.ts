/**
 * `link_watermarks` repository.
 *
 * Tracks, per (peer instance, SD) pair, how far `notecove link` / `notecove
 * sync-agent` has gotten acknowledging activity/deletion sequences from that peer.
 * On reconnect, the handshake is populated from this table so both sides resume
 * exactly where they left off, across all configured SDs.
 *
 * Renamed from `ssh_link_watermarks` — the table is transport-agnostic; `local-fs`
 * links use it identically to `ssh-frame` links.
 *
 * This lives in `@notecove/cli` (not `@notecove/shared`) because `notecove link` /
 * `notecove sync-agent` are standalone Node processes with no Electron/desktop app on
 * either side, and `better-sqlite3` is a Node-native module that `@notecove/shared`
 * must not depend on (it also runs in JavaScriptCore on iOS).
 *
 * @see ADR/architecture/headless-disconnected-mode.md, "Watermark Persistence"
 */

import type Database from 'better-sqlite3';

export interface LinkWatermark {
  peerInstanceId: string;
  sdId: string;
  activitySeq: number;
  deletionSeq: number;
  updatedAt: number;
}

export interface LinkWatermarkUpdate {
  activitySeq: number;
  deletionSeq: number;
}

interface LinkWatermarkRow {
  peer_instance_id: string;
  sd_id: string;
  activity_seq: number;
  deletion_seq: number;
  updated_at: number;
}

function rowToWatermark(row: LinkWatermarkRow): LinkWatermark {
  return {
    peerInstanceId: row.peer_instance_id,
    sdId: row.sd_id,
    activitySeq: row.activity_seq,
    deletionSeq: row.deletion_seq,
    updatedAt: row.updated_at,
  };
}

export class LinkWatermarkRepository {
  constructor(
    private readonly db: InstanceType<typeof Database>,
    private readonly now: () => number = () => Date.now()
  ) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS link_watermarks (
        peer_instance_id TEXT NOT NULL,
        sd_id            TEXT NOT NULL,
        activity_seq     INTEGER NOT NULL DEFAULT 0,
        deletion_seq     INTEGER NOT NULL DEFAULT 0,
        updated_at       INTEGER NOT NULL,
        PRIMARY KEY (peer_instance_id, sd_id)
      );
    `);
  }

  getWatermark(peerInstanceId: string, sdId: string): LinkWatermark | undefined {
    const row = this.db
      .prepare('SELECT * FROM link_watermarks WHERE peer_instance_id = ? AND sd_id = ?')
      .get(peerInstanceId, sdId) as LinkWatermarkRow | undefined;

    return row ? rowToWatermark(row) : undefined;
  }

  upsertWatermark(peerInstanceId: string, sdId: string, update: LinkWatermarkUpdate): void {
    this.db
      .prepare(
        `INSERT INTO link_watermarks (peer_instance_id, sd_id, activity_seq, deletion_seq, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (peer_instance_id, sd_id) DO UPDATE SET
           activity_seq = excluded.activity_seq,
           deletion_seq = excluded.deletion_seq,
           updated_at = excluded.updated_at`
      )
      .run(peerInstanceId, sdId, update.activitySeq, update.deletionSeq, this.now());
  }

  getAllWatermarksForSd(sdId: string): LinkWatermark[] {
    const rows = this.db
      .prepare('SELECT * FROM link_watermarks WHERE sd_id = ?')
      .all(sdId) as LinkWatermarkRow[];

    return rows.map(rowToWatermark);
  }
}
