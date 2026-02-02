/**
 * Task Sync State Repository
 *
 * Manages task sync state (cached CRDT state + vector clocks) for fast loading.
 * Phase 4: Separate task storage
 */

import type { TaskSyncState, DatabaseAdapter } from '@notecove/shared';

export class TaskSyncStateRepository {
  constructor(private adapter: DatabaseAdapter) {}

  async getTaskSyncState(taskId: string, sdId: string): Promise<TaskSyncState | null> {
    const row = await this.adapter.get<{
      task_id: string;
      sd_id: string;
      vector_clock: string;
      document_state: Buffer;
      updated_at: number;
    }>('SELECT * FROM task_sync_state WHERE task_id = ? AND sd_id = ?', [taskId, sdId]);

    if (!row) {
      return null;
    }

    return {
      taskId: row.task_id,
      sdId: row.sd_id,
      vectorClock: row.vector_clock,
      documentState: new Uint8Array(row.document_state),
      updatedAt: row.updated_at,
    };
  }

  async deleteTaskSyncState(taskId: string, sdId: string): Promise<void> {
    await this.adapter.exec('DELETE FROM task_sync_state WHERE task_id = ? AND sd_id = ?', [
      taskId,
      sdId,
    ]);
  }

  async upsertTaskSyncState(state: TaskSyncState): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO task_sync_state (task_id, sd_id, vector_clock, document_state, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(task_id, sd_id) DO UPDATE SET
         vector_clock = excluded.vector_clock,
         document_state = excluded.document_state,
         updated_at = excluded.updated_at`,
      [
        state.taskId,
        state.sdId,
        state.vectorClock,
        Buffer.from(state.documentState),
        state.updatedAt,
      ]
    );
  }
}
