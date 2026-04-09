/**
 * Link Repository
 * Handles all inter-note link operations
 */

import type { BacklinkItem, DatabaseAdapter, NoteCache, EntityId } from '@notecove/shared';
import { formatTaskSlug, MIN_UNIQUE_PREFIX_LENGTH } from '@notecove/shared';

export class LinkRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  /**
   * Add a link from source note to target note
   * @param sourceNoteId Note containing the link
   * @param targetNoteId Note being linked to
   * @returns true if link was added, false if target note doesn't exist yet
   */
  async addLink(sourceNoteId: EntityId, targetNoteId: EntityId): Promise<boolean> {
    try {
      await this.adapter.exec(
        'INSERT OR IGNORE INTO note_links (source_note_id, target_note_id) VALUES (?, ?)',
        [sourceNoteId, targetNoteId]
      );
      return true;
    } catch (error: unknown) {
      // Handle FOREIGN KEY constraint failure gracefully
      // This happens when the target note hasn't been discovered/synced yet
      // Note: SqliteError from better-sqlite3 may not always pass instanceof Error check,
      // so we use a more robust message extraction
      const errorMessage =
        error instanceof Error
          ? error.message
          : error && typeof error === 'object' && 'message' in error
            ? String((error as { message: unknown }).message)
            : String(error);

      if (errorMessage.includes('FOREIGN KEY constraint failed')) {
        console.log(
          `[LinkRepository] Skipping link ${sourceNoteId} -> ${targetNoteId}: target note not yet in database`
        );
        return false;
      }
      throw error;
    }
  }

  /**
   * Remove a link from source note to target note
   * @param sourceNoteId Note containing the link
   * @param targetNoteId Note being linked to
   */
  async removeLink(sourceNoteId: EntityId, targetNoteId: EntityId): Promise<void> {
    await this.adapter.exec(
      'DELETE FROM note_links WHERE source_note_id = ? AND target_note_id = ?',
      [sourceNoteId, targetNoteId]
    );
  }

  /**
   * Get all links from a specific note (outgoing links)
   * @param sourceNoteId Note to get links from
   * @returns Array of target note IDs
   */
  async getLinksFromNote(sourceNoteId: EntityId): Promise<EntityId[]> {
    const rows = await this.adapter.all<{ target_note_id: string }>(
      'SELECT target_note_id FROM note_links WHERE source_note_id = ?',
      [sourceNoteId]
    );

    return rows.map((row) => row.target_note_id);
  }

  /**
   * Get all links to a specific note (incoming links/backlinks)
   * @param targetNoteId Note to get backlinks to
   * @returns Array of source note IDs
   */
  async getLinksToNote(targetNoteId: EntityId): Promise<EntityId[]> {
    const rows = await this.adapter.all<{ source_note_id: string }>(
      'SELECT source_note_id FROM note_links WHERE target_note_id = ?',
      [targetNoteId]
    );

    return rows.map((row) => row.source_note_id);
  }

  /**
   * Get all notes that link to a specific note (with full note details)
   * @param targetNoteId Note to get backlinks to
   * @returns Array of note cache entries
   */
  async getBacklinks(targetNoteId: EntityId): Promise<NoteCache[]> {
    const rows = await this.adapter.all<{
      id: string;
      title: string;
      sd_id: string;
      folder_id: string | null;
      created: number;
      modified: number;
      deleted: number;
      pinned: number;
      content_preview: string;
      content_text: string;
    }>(
      `SELECT n.* FROM notes n
       INNER JOIN note_links nl ON n.id = nl.source_note_id
       WHERE nl.target_note_id = ? AND n.deleted = 0
       ORDER BY n.modified DESC`,
      [targetNoteId]
    );

    return rows.map((row) => this.mapNoteRow(row));
  }

  /**
   * Get all notes/tasks that link to a specific note or task, with task metadata
   * when the source is also a task.
   *
   * Searches both note_links (note→note) and note_task_links (note/task→task)
   * so that task-to-task links in project view show up as backlinks.
   */
  async getBacklinksEnriched(targetNoteId: EntityId): Promise<BacklinkItem[]> {
    const rows = await this.adapter.all<{
      id: string;
      title: string;
      sd_id: string;
      folder_id: string | null;
      created: number;
      modified: number;
      deleted: number;
      pinned: number;
      content_preview: string;
      content_text: string;
      project_slug_prefix: string | null;
      state_name: string | null;
      state_color: string | null;
    }>(
      `SELECT n.*,
              p.slug_prefix AS project_slug_prefix,
              ps.name AS state_name,
              ps.color AS state_color
       FROM notes n
       LEFT JOIN tasks t ON t.note_id = n.id
       LEFT JOIN projects p ON p.id = t.project_id
       LEFT JOIN project_states ps ON ps.id = t.state_id AND ps.project_id = t.project_id
       WHERE n.deleted = 0
         AND (
           EXISTS (SELECT 1 FROM note_links nl WHERE nl.source_note_id = n.id AND nl.target_note_id = ?)
           OR
           EXISTS (SELECT 1 FROM note_task_links ntl WHERE ntl.source_note_id = n.id AND ntl.target_task_id = ?)
         )
       ORDER BY n.modified DESC`,
      [targetNoteId, targetNoteId]
    );

    return rows.map((row) => {
      const base = this.mapNoteRow(row);
      const item: BacklinkItem = { ...base };
      if (row.project_slug_prefix && row.state_name && row.state_color) {
        let slug: string;
        try {
          slug = formatTaskSlug(row.project_slug_prefix, row.id, MIN_UNIQUE_PREFIX_LENGTH).short;
        } catch {
          slug = `${row.project_slug_prefix}-${row.id.substring(0, MIN_UNIQUE_PREFIX_LENGTH)}`;
        }
        item.task = {
          projectSlugPrefix: row.project_slug_prefix,
          slug,
          stateName: row.state_name,
          stateColor: row.state_color,
        };
      }
      return item;
    });
  }

  /**
   * Remove all links from a note (useful when deleting a note)
   * @param noteId Note to remove all links from
   */
  async removeAllLinksFromNote(noteId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM note_links WHERE source_note_id = ?', [noteId]);
  }

  /**
   * Remove all links to a note (useful when deleting a note)
   * @param noteId Note to remove all links to
   */
  async removeAllLinksToNote(noteId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM note_links WHERE target_note_id = ?', [noteId]);
  }

  private mapNoteRow(row: {
    id: string;
    title: string;
    sd_id: string;
    folder_id: string | null;
    created: number;
    modified: number;
    deleted: number;
    pinned: number;
    content_preview: string;
    content_text: string;
  }): NoteCache {
    return {
      id: row.id,
      title: row.title,
      sdId: row.sd_id,
      folderId: row.folder_id,
      created: row.created,
      modified: row.modified,
      deleted: row.deleted === 1,
      pinned: row.pinned === 1,
      contentPreview: row.content_preview,
      contentText: row.content_text,
    };
  }
}
