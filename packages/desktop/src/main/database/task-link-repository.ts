/**
 * Task Link Repository
 * Handles note→task link reference tracking
 */

import type { DatabaseAdapter, EntityId } from '@notecove/shared';

export class TaskLinkRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  /**
   * Add a link from a note to a task
   * @returns true if link was added, false if target task doesn't exist
   */
  async addTaskLink(sourceNoteId: EntityId, targetTaskId: EntityId): Promise<boolean> {
    try {
      await this.adapter.exec(
        'INSERT OR IGNORE INTO note_task_links (source_note_id, target_task_id) VALUES (?, ?)',
        [sourceNoteId, targetTaskId]
      );
      return true;
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : error && typeof error === 'object' && 'message' in error
            ? String((error as { message: unknown }).message)
            : String(error);

      if (errorMessage.includes('FOREIGN KEY constraint failed')) {
        return false;
      }
      throw error;
    }
  }

  /**
   * Remove a link from a note to a task
   */
  async removeTaskLink(sourceNoteId: EntityId, targetTaskId: EntityId): Promise<void> {
    await this.adapter.exec(
      'DELETE FROM note_task_links WHERE source_note_id = ? AND target_task_id = ?',
      [sourceNoteId, targetTaskId]
    );
  }

  /**
   * Get all task IDs linked from a specific note (outgoing task links)
   */
  async getTaskLinksFromNote(sourceNoteId: EntityId): Promise<EntityId[]> {
    const rows = await this.adapter.all<{ target_task_id: string }>(
      'SELECT target_task_id FROM note_task_links WHERE source_note_id = ?',
      [sourceNoteId]
    );
    return rows.map((row) => row.target_task_id);
  }

  /**
   * Get all note IDs that link to a specific task (incoming references)
   */
  async getNotesLinkingToTask(targetTaskId: EntityId): Promise<EntityId[]> {
    const rows = await this.adapter.all<{ source_note_id: string }>(
      'SELECT source_note_id FROM note_task_links WHERE target_task_id = ?',
      [targetTaskId]
    );
    return rows.map((row) => row.source_note_id);
  }

  /**
   * Remove all task links from a note
   */
  async removeAllTaskLinksFromNote(noteId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM note_task_links WHERE source_note_id = ?', [noteId]);
  }
}
