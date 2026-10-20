import type { DatabaseAdapter } from '@notecove/shared';

export interface PendingSdDeletion {
  sdId: string;
  path: string;
  name: string;
  wasEncrypted: boolean;
  newSdId: string;
  recordedAt: number;
}

export class PendingSdDeletionsRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async record(entry: PendingSdDeletion): Promise<void> {
    await this.adapter.exec(
      `INSERT OR REPLACE INTO pending_sd_deletions
         (sd_id, path, name, was_encrypted, new_sd_id, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        entry.sdId,
        entry.path,
        entry.name,
        entry.wasEncrypted ? 1 : 0,
        entry.newSdId,
        entry.recordedAt,
      ]
    );
  }

  async findBySdId(sdId: string): Promise<PendingSdDeletion | null> {
    const rows = await this.adapter.all<{
      sd_id: string;
      path: string;
      name: string;
      was_encrypted: number;
      new_sd_id: string;
      recorded_at: number;
    }>(
      `SELECT sd_id, path, name, was_encrypted, new_sd_id, recorded_at
       FROM pending_sd_deletions
       WHERE sd_id = ?`,
      [sdId]
    );
    if (rows.length === 0) return null;
    return this.mapRow(rows[0]!);
  }

  async listAll(): Promise<PendingSdDeletion[]> {
    const rows = await this.adapter.all<{
      sd_id: string;
      path: string;
      name: string;
      was_encrypted: number;
      new_sd_id: string;
      recorded_at: number;
    }>(
      `SELECT sd_id, path, name, was_encrypted, new_sd_id, recorded_at
       FROM pending_sd_deletions
       ORDER BY recorded_at ASC`
    );
    return rows.map((r) => this.mapRow(r));
  }

  async remove(sdId: string): Promise<void> {
    await this.adapter.exec(`DELETE FROM pending_sd_deletions WHERE sd_id = ?`, [sdId]);
  }

  private mapRow(r: {
    sd_id: string;
    path: string;
    name: string;
    was_encrypted: number;
    new_sd_id: string;
    recorded_at: number;
  }): PendingSdDeletion {
    return {
      sdId: r.sd_id,
      path: r.path,
      name: r.name,
      wasEncrypted: r.was_encrypted === 1,
      newSdId: r.new_sd_id,
      recordedAt: r.recorded_at,
    };
  }
}
