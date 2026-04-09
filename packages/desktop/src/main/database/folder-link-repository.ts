/**
 * Folder Link Repository
 * Handles note→folder link reference tracking
 */

import type { DatabaseAdapter, EntityId } from '@notecove/shared';

export class FolderLinkRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  /**
   * Add a link from a note to a folder
   * @returns true if link was added, false if target folder doesn't exist
   */
  async addFolderLink(sourceNoteId: EntityId, targetFolderId: EntityId): Promise<boolean> {
    try {
      await this.adapter.exec(
        'INSERT OR IGNORE INTO note_folder_links (source_note_id, target_folder_id) VALUES (?, ?)',
        [sourceNoteId, targetFolderId]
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
   * Remove a link from a note to a folder
   */
  async removeFolderLink(sourceNoteId: EntityId, targetFolderId: EntityId): Promise<void> {
    await this.adapter.exec(
      'DELETE FROM note_folder_links WHERE source_note_id = ? AND target_folder_id = ?',
      [sourceNoteId, targetFolderId]
    );
  }

  /**
   * Get all folder IDs linked from a specific note (outgoing folder links)
   */
  async getFolderLinksFromNote(sourceNoteId: EntityId): Promise<EntityId[]> {
    const rows = await this.adapter.all<{ target_folder_id: string }>(
      'SELECT target_folder_id FROM note_folder_links WHERE source_note_id = ?',
      [sourceNoteId]
    );
    return rows.map((row) => row.target_folder_id);
  }

  /**
   * Get all note IDs that link to a specific folder (incoming references)
   */
  async getNotesLinkingToFolder(targetFolderId: EntityId): Promise<EntityId[]> {
    const rows = await this.adapter.all<{ source_note_id: string }>(
      'SELECT source_note_id FROM note_folder_links WHERE target_folder_id = ?',
      [targetFolderId]
    );
    return rows.map((row) => row.source_note_id);
  }

  /**
   * Remove all folder links from a note
   */
  async removeAllFolderLinksFromNote(noteId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM note_folder_links WHERE source_note_id = ?', [noteId]);
  }
}
