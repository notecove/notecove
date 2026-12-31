/**
 * Reference Sync State Repository
 *
 * Manages reference CRDT sync state (cached doc state + vector clocks) for fast loading.
 * Follows the same pattern as TaskSyncStateRepository.
 */

import type { ReferenceSyncState, DatabaseAdapter } from '@notecove/shared';

export class ReferenceSyncStateRepository {
  constructor(private adapter: DatabaseAdapter) {}

  async getReferenceSyncState(
    referenceId: string,
    sdId: string
  ): Promise<ReferenceSyncState | null> {
    const row = await this.adapter.get<{
      reference_id: string;
      sd_id: string;
      vector_clock: string;
      document_state: Buffer;
      updated_at: number;
    }>('SELECT * FROM reference_sync_state WHERE reference_id = ? AND sd_id = ?', [
      referenceId,
      sdId,
    ]);

    if (!row) {
      return null;
    }

    return {
      referenceId: row.reference_id,
      sdId: row.sd_id,
      vectorClock: row.vector_clock,
      documentState: new Uint8Array(row.document_state),
      updatedAt: row.updated_at,
    };
  }

  async getReferenceSyncStatesBySd(sdId: string): Promise<ReferenceSyncState[]> {
    const rows = await this.adapter.all<{
      reference_id: string;
      sd_id: string;
      vector_clock: string;
      document_state: Buffer;
      updated_at: number;
    }>('SELECT * FROM reference_sync_state WHERE sd_id = ?', [sdId]);

    return rows.map((row) => ({
      referenceId: row.reference_id,
      sdId: row.sd_id,
      vectorClock: row.vector_clock,
      documentState: new Uint8Array(row.document_state),
      updatedAt: row.updated_at,
    }));
  }

  async deleteReferenceSyncState(referenceId: string, sdId: string): Promise<void> {
    await this.adapter.exec(
      'DELETE FROM reference_sync_state WHERE reference_id = ? AND sd_id = ?',
      [referenceId, sdId]
    );
  }

  async upsertReferenceSyncState(state: ReferenceSyncState): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO reference_sync_state (reference_id, sd_id, vector_clock, document_state, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(reference_id, sd_id) DO UPDATE SET
         vector_clock = excluded.vector_clock,
         document_state = excluded.document_state,
         updated_at = excluded.updated_at`,
      [
        state.referenceId,
        state.sdId,
        state.vectorClock,
        Buffer.from(state.documentState),
        state.updatedAt,
      ]
    );
  }
}
