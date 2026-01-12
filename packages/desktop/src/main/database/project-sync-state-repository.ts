/**
 * Project Sync State Repository
 * Handles project CRDT sync state operations
 * @see plans/task-tracking-system/PLAN-PHASE-4-BIS.md
 */

import type { DatabaseAdapter, ProjectSyncStateDb } from '@notecove/shared';

export class ProjectSyncStateRepository implements ProjectSyncStateDb {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async getProjectSyncState(
    projectId: string,
    sdId: string
  ): Promise<{
    projectId: string;
    sdId: string;
    vectorClock: string;
    documentState: Uint8Array;
    updatedAt: number;
  } | null> {
    const row = await this.adapter.get<{
      project_id: string;
      sd_id: string;
      vector_clock: string;
      document_state: Buffer;
      updated_at: number;
    }>('SELECT * FROM project_sync_state WHERE project_id = ? AND sd_id = ?', [projectId, sdId]);

    if (!row) return null;

    return {
      projectId: row.project_id,
      sdId: row.sd_id,
      vectorClock: row.vector_clock,
      documentState: new Uint8Array(row.document_state),
      updatedAt: row.updated_at,
    };
  }

  async upsertProjectSyncState(state: {
    projectId: string;
    sdId: string;
    vectorClock: string;
    documentState: Uint8Array;
    updatedAt: number;
  }): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO project_sync_state (project_id, sd_id, vector_clock, document_state, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(project_id, sd_id) DO UPDATE SET
         vector_clock = excluded.vector_clock,
         document_state = excluded.document_state,
         updated_at = excluded.updated_at`,
      [
        state.projectId,
        state.sdId,
        state.vectorClock,
        Buffer.from(state.documentState),
        state.updatedAt,
      ]
    );
  }

  async deleteProjectSyncState(projectId: string, sdId: string): Promise<void> {
    await this.adapter.exec('DELETE FROM project_sync_state WHERE project_id = ? AND sd_id = ?', [
      projectId,
      sdId,
    ]);
  }

  async getProjectSyncStatesBySd(sdId: string): Promise<
    Array<{
      projectId: string;
      sdId: string;
      vectorClock: string;
      documentState: Uint8Array;
      updatedAt: number;
    }>
  > {
    const rows = await this.adapter.all<{
      project_id: string;
      sd_id: string;
      vector_clock: string;
      document_state: Buffer;
      updated_at: number;
    }>('SELECT * FROM project_sync_state WHERE sd_id = ?', [sdId]);

    return rows.map((row) => ({
      projectId: row.project_id,
      sdId: row.sd_id,
      vectorClock: row.vector_clock,
      documentState: new Uint8Array(row.document_state),
      updatedAt: row.updated_at,
    }));
  }

  async deleteProjectSyncStatesBySd(sdId: string): Promise<void> {
    await this.adapter.exec('DELETE FROM project_sync_state WHERE sd_id = ?', [sdId]);
  }
}
