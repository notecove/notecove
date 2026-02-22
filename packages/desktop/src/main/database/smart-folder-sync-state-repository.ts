/**
 * Smart Folder Sync State Repository
 * Handles smart folder CRDT sync state operations (singleton per SD)
 * @see plans/virtual-folders/plan-final.md
 */

import type { DatabaseAdapter, SmartFolderSyncStateDb } from '@notecove/shared';

export class SmartFolderSyncStateRepository implements SmartFolderSyncStateDb {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async getSmartFolderSyncState(sdId: string): Promise<{
    sdId: string;
    vectorClock: string;
    documentState: Uint8Array;
    updatedAt: number;
  } | null> {
    const row = await this.adapter.get<{
      sd_id: string;
      vector_clock: string;
      document_state: Buffer;
      updated_at: number;
    }>('SELECT * FROM smart_folder_sync_state WHERE sd_id = ?', [sdId]);

    if (!row) return null;

    return {
      sdId: row.sd_id,
      vectorClock: row.vector_clock,
      documentState: new Uint8Array(row.document_state),
      updatedAt: row.updated_at,
    };
  }

  async upsertSmartFolderSyncState(state: {
    sdId: string;
    vectorClock: string;
    documentState: Uint8Array;
    updatedAt: number;
  }): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO smart_folder_sync_state (sd_id, vector_clock, document_state, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(sd_id) DO UPDATE SET
         vector_clock = excluded.vector_clock,
         document_state = excluded.document_state,
         updated_at = excluded.updated_at`,
      [state.sdId, state.vectorClock, Buffer.from(state.documentState), state.updatedAt]
    );
  }

  async deleteSmartFolderSyncState(sdId: string): Promise<void> {
    await this.adapter.exec('DELETE FROM smart_folder_sync_state WHERE sd_id = ?', [sdId]);
  }
}
