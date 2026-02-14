/**
 * Task Deletion Service
 *
 * Coordinates deletion of tasks with their attachments.
 * Ensures attachments are marked for deletion when tasks are deleted.
 *
 * @see plans/task-attachments/PLAN.md Phase 3.7.2
 */

import type { Database, FileSystemAdapter } from '@notecove/shared';
import { MediaStorage, SyncDirectoryStructure } from '@notecove/shared';

export interface TaskDeletionOptions {
  /** Whether to mark attachments for deletion (default: true) */
  markAttachmentsDeleted?: boolean;
}

/**
 * Service for handling task deletion with attachment cleanup
 */
export class TaskDeletionService {
  constructor(
    private readonly database: Database,
    private readonly fs: FileSystemAdapter
  ) {}

  /**
   * Delete a task and mark its attachments for deletion
   * @param taskId Task ID to delete
   * @param sdId Storage directory ID
   * @param options Deletion options
   */
  async deleteTask(taskId: string, sdId: string, options: TaskDeletionOptions = {}): Promise<void> {
    const { markAttachmentsDeleted = true } = options;

    // Mark attachments for deletion if requested
    if (markAttachmentsDeleted) {
      await this.markTaskAttachmentsDeleted(taskId, sdId);
    }

    // Delete the task
    await this.database.deleteTask(taskId);

    console.log(`[TaskDeletion] Deleted task ${taskId}`, {
      attachmentsMarked: markAttachmentsDeleted,
    });
  }

  /**
   * Mark all attachments for a task as deleted
   * @param taskId Task ID
   * @param sdId Storage directory ID
   * @returns Number of attachments marked
   */
  async markTaskAttachmentsDeleted(taskId: string, sdId: string): Promise<number> {
    const attachmentIds = await this.listTaskAttachments(taskId, sdId);

    if (attachmentIds.length === 0) {
      return 0;
    }

    const count = await this.database.markAttachmentsDeleted(attachmentIds);

    console.log(`[TaskDeletion] Marked ${count} attachments for deletion for task ${taskId}`);

    return count;
  }

  /**
   * Unmark attachments when task is restored
   * @param taskId Task ID
   * @param sdId Storage directory ID
   * @returns Number of attachments unmarked
   */
  async unmarkTaskAttachmentsDeleted(taskId: string, sdId: string): Promise<number> {
    const attachmentIds = await this.listTaskAttachments(taskId, sdId);

    if (attachmentIds.length === 0) {
      return 0;
    }

    const count = await this.database.unmarkAttachmentsDeleted(attachmentIds);

    console.log(`[TaskDeletion] Unmarked ${count} attachments for task ${taskId}`);

    return count;
  }

  /**
   * List all attachment IDs for a task
   * @param taskId Task ID
   * @param sdId Storage directory ID
   * @returns Array of attachment IDs
   */
  private async listTaskAttachments(taskId: string, sdId: string): Promise<string[]> {
    try {
      // Get SD path
      const sd = await this.database.getStorageDir(sdId);
      if (!sd) {
        console.warn(`[TaskDeletion] Storage directory not found: ${sdId}`);
        return [];
      }

      // Create MediaStorage instance
      const sdStructure = new SyncDirectoryStructure(this.fs, {
        id: sdId,
        path: sd.path,
        label: sd.name,
      });
      const mediaStorage = new MediaStorage(this.fs, sdStructure);

      // List all attachments for the task
      const mediaList = await mediaStorage.listMedia('task', taskId);

      return mediaList.map((media) => media.attachmentId);
    } catch (error) {
      console.error(`[TaskDeletion] Failed to list attachments for task ${taskId}:`, error);
      return [];
    }
  }
}
