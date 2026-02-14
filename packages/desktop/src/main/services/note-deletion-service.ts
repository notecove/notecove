/**
 * Note Deletion Service
 *
 * Coordinates deletion of notes with their attachments.
 * Ensures attachments are marked for deletion when notes are deleted.
 *
 * @see plans/task-attachments/PLAN.md Phase 3.7.2
 */

import type { Database, FileSystemAdapter } from '@notecove/shared';
import { MediaStorage, SyncDirectoryStructure } from '@notecove/shared';

export interface NoteDeletionOptions {
  /** Whether to mark attachments for deletion (default: true) */
  markAttachmentsDeleted?: boolean;
}

/**
 * Service for handling note deletion with attachment cleanup
 */
export class NoteDeletionService {
  constructor(
    private readonly database: Database,
    private readonly fs: FileSystemAdapter
  ) {}

  /**
   * Delete a note and mark its attachments for deletion
   * @param noteId Note ID to delete
   * @param sdId Storage directory ID
   * @param options Deletion options
   */
  async deleteNote(noteId: string, sdId: string, options: NoteDeletionOptions = {}): Promise<void> {
    const { markAttachmentsDeleted = true } = options;

    // Mark attachments for deletion if requested
    if (markAttachmentsDeleted) {
      await this.markNoteAttachmentsDeleted(noteId, sdId);
    }

    // Delete the note
    await this.database.deleteNote(noteId);

    console.log(`[NoteDeletion] Deleted note ${noteId}`, {
      attachmentsMarked: markAttachmentsDeleted,
    });
  }

  /**
   * Mark all attachments for a note as deleted
   * @param noteId Note ID
   * @param sdId Storage directory ID
   * @returns Number of attachments marked
   */
  async markNoteAttachmentsDeleted(noteId: string, sdId: string): Promise<number> {
    const attachmentIds = await this.listNoteAttachments(noteId, sdId);

    if (attachmentIds.length === 0) {
      return 0;
    }

    const count = await this.database.markAttachmentsDeleted(attachmentIds);

    console.log(`[NoteDeletion] Marked ${count} attachments for deletion for note ${noteId}`);

    return count;
  }

  /**
   * Unmark attachments when note is restored
   * @param noteId Note ID
   * @param sdId Storage directory ID
   * @returns Number of attachments unmarked
   */
  async unmarkNoteAttachmentsDeleted(noteId: string, sdId: string): Promise<number> {
    const attachmentIds = await this.listNoteAttachments(noteId, sdId);

    if (attachmentIds.length === 0) {
      return 0;
    }

    const count = await this.database.unmarkAttachmentsDeleted(attachmentIds);

    console.log(`[NoteDeletion] Unmarked ${count} attachments for note ${noteId}`);

    return count;
  }

  /**
   * List all attachment IDs for a note
   * @param noteId Note ID
   * @param sdId Storage directory ID
   * @returns Array of attachment IDs
   */
  private async listNoteAttachments(noteId: string, sdId: string): Promise<string[]> {
    try {
      // Get SD path
      const sd = await this.database.getStorageDir(sdId);
      if (!sd) {
        console.warn(`[NoteDeletion] Storage directory not found: ${sdId}`);
        return [];
      }

      // Create MediaStorage instance
      const sdStructure = new SyncDirectoryStructure(this.fs, {
        id: sdId,
        path: sd.path,
        label: sd.name,
      });
      const mediaStorage = new MediaStorage(this.fs, sdStructure);

      // List all attachments for the note
      const mediaList = await mediaStorage.listMedia('note', noteId);

      return mediaList.map((media) => media.attachmentId);
    } catch (error) {
      console.error(`[NoteDeletion] Failed to list attachments for note ${noteId}:`, error);
      return [];
    }
  }
}
