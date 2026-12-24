/**
 * Note Repository
 * Handles all note cache operations
 */

import type {
  DatabaseAdapter,
  NoteCache,
  SearchResult,
  EntityId,
  TagFilter,
} from '@notecove/shared';
import type { HeadingInfo } from '@notecove/shared';
import {
  isNoteSlugPattern,
  parseNoteSlug,
  normalizeUuid,
  resolveLinksBatched,
  resolveLinks,
  TASK_LINK_PATTERN,
  compactToUuid,
} from '@notecove/shared';
import { transformForFts } from './adapter';
import { buildTagFilterSQL } from './tag-filter-sql';

/**
 * Columns selected for list-scope queries (getNotesByFolder, getNotesBySd).
 * Excludes content_text to avoid loading full note content for every item in the list —
 * only content_preview is needed for rendering. Single-note queries (getNote, getNotes)
 * still use SELECT * to retrieve full content.
 */
const NOTE_LIST_COLUMNS = `
  notes.id,
  notes.title,
  notes.sd_id,
  notes.folder_id,
  notes.created,
  notes.modified,
  notes.deleted,
  notes.pinned,
  notes.content_preview,
  notes.list_position,
  notes.folder_list_position,
  notes.headings_json
`.trim();

const NOTE_LIST_COLUMNS_WITH_TEXT = `${NOTE_LIST_COLUMNS}, notes.content_text`.trim();

interface NoteListQueryOptions {
  /** When true, also select and return the real contentText instead of ''. */
  includeContentText?: boolean;
}

export class NoteRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async upsertNote(note: NoteCache): Promise<void> {
    // Insert/update the notes table
    await this.adapter.exec(
      `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text, list_position, folder_list_position, headings_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         sd_id = CASE WHEN excluded.modified > notes.modified THEN excluded.sd_id ELSE notes.sd_id END,
         folder_id = excluded.folder_id,
         created = excluded.created,
         modified = excluded.modified,
         deleted = excluded.deleted,
         pinned = excluded.pinned,
         content_preview = excluded.content_preview,
         content_text = excluded.content_text,
         list_position = excluded.list_position,
         folder_list_position = excluded.folder_list_position,
         headings_json = excluded.headings_json`,
      [
        note.id,
        note.title,
        note.sdId,
        note.folderId,
        note.created,
        note.modified,
        note.deleted ? 1 : 0,
        note.pinned ? 1 : 0,
        note.contentPreview,
        note.contentText,
        note.listPosition ?? null,
        note.folderListPosition ?? null,
        note.headingsJson ?? null,
      ]
    );

    // Update FTS table with resolved links (schema v18+)
    try {
      // Get the rowid for FTS update
      const row = await this.adapter.get<{ rowid: number }>(
        'SELECT rowid FROM notes WHERE id = ?',
        [note.id]
      );
      if (!row) {
        console.warn(
          `[NoteRepository] Failed to get rowid for note ${note.id}, skipping FTS update`
        );
        return;
      }

      // Resolve [[uuid]] links to [[title]] for FTS indexing
      // Note: We resolve from raw contentText here (not contentPreview) to get full content for FTS
      const linkResolver = async (linkNoteId: string) => {
        try {
          const linkedNote = await this.getNote(linkNoteId);
          return linkedNote?.title ?? null;
        } catch (err) {
          console.warn(`[NoteRepository] Failed to get linked note ${linkNoteId}:`, err);
          return null;
        }
      };
      const resolvedTitle = await resolveLinks(note.title, linkResolver);
      const resolvedNoteLinks = await resolveLinks(note.contentText, linkResolver);

      // Resolve [[T:taskId|...]] task links to "SLUG-xxx currentTitle" for FTS indexing
      const resolvedContent = await this.resolveTaskLinksForFts(resolvedNoteLinks);

      // Apply FTS transformations for hashtags and slash commands
      const transformedTitle = transformForFts(resolvedTitle);
      const transformedContent = transformForFts(resolvedContent);

      // Update FTS table with resolved links and FTS transformations
      // Use INSERT OR REPLACE to handle concurrent upsert races atomically
      await this.adapter.exec(
        'INSERT OR REPLACE INTO notes_fts(rowid, note_id, title, content) VALUES (?, ?, ?, ?)',
        [row.rowid, note.id, transformedTitle, transformedContent]
      );
    } catch (err) {
      console.error(`[NoteRepository] Failed to update FTS for note ${note.id}:`, err);
      // Don't throw - FTS update failure shouldn't break note upsertion
    }
  }

  /**
   * Update only the content-derived cache columns for a note.
   *
   * Unlike upsertNote(), this never touches the title column. This prevents a
   * race between concurrent note:applyUpdate calls (which read the note early,
   * before the title debounce fires) and note:updateTitle (which writes the
   * correct title). Using a targeted UPDATE means a stale applyUpdate that
   * completes after updateTitle can't overwrite the correct title.
   */
  /**
   * Get all non-deleted notes' current headings_json for the one-time
   * headings backfill (see headings-backfill.ts). Only the columns needed
   * to decide whether a note needs re-extraction are selected.
   */
  async getNotesForHeadingsBackfill(): Promise<
    Array<{ id: string; sdId: string; headingsJson: string | null }>
  > {
    const rows = await this.adapter.all<{
      id: string;
      sd_id: string;
      headings_json: string | null;
    }>('SELECT id, sd_id, headings_json FROM notes WHERE deleted = 0');

    return rows.map((row) => ({
      id: row.id,
      sdId: row.sd_id,
      headingsJson: row.headings_json,
    }));
  }

  /**
   * Update only the headings_json column for a note. Narrower than
   * updateNoteContentCache(), which also requires contentPreview/contentText —
   * unlike heading extraction, those aren't recomputed by the headings backfill.
   */
  async updateNoteHeadingsCache(noteId: string, headingsJson: string | null): Promise<void> {
    await this.adapter.exec('UPDATE notes SET headings_json = ? WHERE id = ?', [
      headingsJson,
      noteId,
    ]);
  }

  async updateNoteContentCache(
    noteId: string,
    contentPreview: string,
    contentText: string,
    headingsJson: string | null
  ): Promise<void> {
    await this.adapter.exec(
      `UPDATE notes SET content_preview = ?, content_text = ?, headings_json = ? WHERE id = ?`,
      [contentPreview, contentText, headingsJson, noteId]
    );

    // Keep FTS in sync — read the current (correct) title from DB for FTS indexing
    try {
      const row = await this.adapter.get<{ rowid: number; title: string }>(
        'SELECT rowid, title FROM notes WHERE id = ?',
        [noteId]
      );
      if (!row) return;

      const linkResolver = async (linkNoteId: string) => {
        try {
          const linkedNote = await this.getNote(linkNoteId);
          return linkedNote?.title ?? null;
        } catch {
          return null;
        }
      };
      const resolvedTitle = await resolveLinks(row.title, linkResolver);
      const resolvedNoteLinks = await resolveLinks(contentText, linkResolver);
      const resolvedContent = await this.resolveTaskLinksForFts(resolvedNoteLinks);

      await this.adapter.exec(
        'INSERT OR REPLACE INTO notes_fts(rowid, note_id, title, content) VALUES (?, ?, ?, ?)',
        [row.rowid, noteId, transformForFts(resolvedTitle), transformForFts(resolvedContent)]
      );
    } catch (err) {
      console.error(`[NoteRepository] Failed to update FTS for note ${noteId}:`, err);
    }
  }

  async getNote(noteId: EntityId): Promise<NoteCache | null> {
    const row = await this.adapter.get<{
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
      list_position: string | null;
      folder_list_position: string | null;
    }>('SELECT * FROM notes WHERE id = ?', [noteId]);

    return row ? this.mapNoteRow(row) : null;
  }

  /**
   * Batch fetch multiple notes by ID in a single query.
   * Returns only notes that exist (non-existent IDs are silently skipped).
   */
  async getNotes(noteIds: EntityId[]): Promise<NoteCache[]> {
    if (noteIds.length === 0) return [];

    const placeholders = noteIds.map(() => '?').join(',');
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
      list_position: string | null;
      folder_list_position: string | null;
    }>(`SELECT * FROM notes WHERE id IN (${placeholders})`, noteIds);

    return rows.map((row) => this.mapNoteRow(row));
  }

  /**
   * Find notes whose ID starts with a given prefix.
   * Used for near-miss link detection ("did you mean?" suggestions).
   *
   * @param partialId - The prefix to match against note IDs
   * @param limit - Maximum number of results (default 5)
   * @returns Array of matching NoteCache objects
   */
  async findByIdPrefix(partialId: string, limit: number = 5): Promise<NoteCache[]> {
    if (!partialId || partialId.length < 3) {
      return [];
    }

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
      list_position: string | null;
      folder_list_position: string | null;
    }>(`SELECT * FROM notes WHERE id LIKE ? AND deleted = 0 LIMIT ?`, [`${partialId}%`, limit]);

    return rows.map((row) => this.mapNoteRow(row));
  }

  /**
   * Batch fetch note titles for multiple note IDs.
   * Used for efficient link resolution in search results.
   *
   * @param noteIds - Array of note IDs to fetch titles for
   * @returns Map of noteId → title (null for deleted/non-existent notes)
   */
  async getNotesTitlesBatch(noteIds: string[]): Promise<Map<string, string | null>> {
    if (noteIds.length === 0) {
      return new Map();
    }

    // Build placeholders for SQL IN clause
    const placeholders = noteIds.map(() => '?').join(',');

    const rows = await this.adapter.all<{
      id: string;
      title: string;
      deleted: number;
    }>(`SELECT id, title, deleted FROM notes WHERE id IN (${placeholders})`, noteIds);

    const titleMap = new Map<string, string | null>();

    // Add found notes to map
    for (const row of rows) {
      titleMap.set(row.id, row.deleted === 1 ? null : row.title);
    }

    // Add null for note IDs that weren't found
    for (const noteId of noteIds) {
      if (!titleMap.has(noteId)) {
        titleMap.set(noteId, null);
      }
    }

    return titleMap;
  }

  async getNotesByFolder(
    folderId: EntityId | null,
    tagFilter?: TagFilter,
    sdId?: string,
    options?: NoteListQueryOptions
  ): Promise<NoteCache[]> {
    const tagSQL = buildTagFilterSQL('notes.id', tagFilter);
    const params: (string | number)[] = [];
    const sdClause = sdId ? ' AND notes.sd_id = ?' : '';
    const columns = options?.includeContentText ? NOTE_LIST_COLUMNS_WITH_TEXT : NOTE_LIST_COLUMNS;

    let sql: string;
    if (folderId === null) {
      sql = `SELECT ${columns} FROM notes
           LEFT JOIN tasks ON tasks.note_id = notes.id
           WHERE notes.folder_id IS NULL AND notes.deleted = 0 AND tasks.note_id IS NULL${sdClause}
           ${tagSQL.clause}
           ORDER BY notes.modified DESC`;
    } else {
      sql = `SELECT ${columns} FROM notes
           LEFT JOIN tasks ON tasks.note_id = notes.id
           WHERE notes.folder_id = ? AND notes.deleted = 0 AND tasks.note_id IS NULL${sdClause}
           ${tagSQL.clause}
           ORDER BY notes.modified DESC`;
      params.push(folderId);
    }
    if (sdId) params.push(sdId);
    params.push(...tagSQL.params);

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
      content_text?: string;
      list_position: string | null;
      folder_list_position: string | null;
      headings_json: string | null;
    }>(sql, params);

    return rows.map((row) => this.mapNoteListRow(row));
  }

  async getNotesBySd(
    sdId: string,
    tagFilter?: TagFilter,
    options?: NoteListQueryOptions
  ): Promise<NoteCache[]> {
    const tagSQL = buildTagFilterSQL('notes.id', tagFilter);
    const columns = options?.includeContentText ? NOTE_LIST_COLUMNS_WITH_TEXT : NOTE_LIST_COLUMNS;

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
      content_text?: string;
      list_position: string | null;
      folder_list_position: string | null;
      headings_json: string | null;
    }>(
      `SELECT ${columns} FROM notes
       LEFT JOIN tasks ON tasks.note_id = notes.id
       WHERE notes.sd_id = ? AND notes.deleted = 0 AND tasks.note_id IS NULL
       ${tagSQL.clause}
       ORDER BY notes.modified DESC`,
      [sdId, ...tagSQL.params]
    );

    return rows.map((row) => this.mapNoteListRow(row));
  }

  async getActiveNotes(options?: NoteListQueryOptions): Promise<NoteCache[]> {
    const columns = options?.includeContentText ? NOTE_LIST_COLUMNS_WITH_TEXT : NOTE_LIST_COLUMNS;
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
      content_text?: string;
      list_position: string | null;
      folder_list_position: string | null;
      headings_json: string | null;
    }>(
      `SELECT ${columns} FROM notes
       LEFT JOIN tasks ON tasks.note_id = notes.id
       WHERE notes.deleted = 0 AND tasks.note_id IS NULL
       ORDER BY notes.modified DESC`
    );

    return rows.map((row) => this.mapNoteListRow(row));
  }

  /**
   * Get recently modified notes (excluding tasks) across all SDs, sorted by modified DESC.
   */
  async getRecentlyModifiedExcludingTasks(limit: number): Promise<NoteCache[]> {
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
      list_position: string | null;
      folder_list_position: string | null;
    }>(
      `SELECT notes.* FROM notes
       LEFT JOIN tasks ON tasks.note_id = notes.id
       WHERE notes.deleted = 0 AND tasks.note_id IS NULL
       ORDER BY notes.modified DESC
       LIMIT ?`,
      [limit]
    );

    return rows.map((row) => this.mapNoteRow(row));
  }

  /**
   * Get recently modified notes (excluding tasks and deleted) within the given time window.
   * @param days - How many days back to look (default: 7)
   * @param limit - Max results (default: 20)
   * @param now - Reference timestamp in ms (default: Date.now()); injectable for testing
   */
  async getRecentNotes({
    days = 7,
    limit = 20,
    now = Date.now(),
    includeContentText = false,
  }: {
    days?: number;
    limit?: number;
    now?: number;
    includeContentText?: boolean;
  } = {}): Promise<NoteCache[]> {
    const cutoff = now - days * 24 * 60 * 60 * 1000;
    const columns = includeContentText ? NOTE_LIST_COLUMNS_WITH_TEXT : NOTE_LIST_COLUMNS;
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
      content_text?: string;
      list_position: string | null;
      folder_list_position: string | null;
      headings_json: string | null;
    }>(
      `SELECT ${columns} FROM notes
       LEFT JOIN tasks ON tasks.note_id = notes.id
       WHERE notes.deleted = 0 AND tasks.note_id IS NULL AND notes.modified >= ?
       ORDER BY notes.modified DESC
       LIMIT ?`,
      [cutoff, limit]
    );
    return rows.map((row) => this.mapNoteListRow(row));
  }

  /**
   * Get cold notes (excluding tasks and deleted) that haven't been modified in coldDays days.
   * Results ordered by modified ASC (oldest first).
   * @param coldDays - Inactivity threshold in days (default: 30)
   * @param limit - Max results (default: 20)
   * @param now - Reference timestamp in ms (default: Date.now()); injectable for testing
   */
  async getColdNotes({
    coldDays = 30,
    limit = 20,
    now = Date.now(),
    includeContentText = false,
  }: {
    coldDays?: number;
    limit?: number;
    now?: number;
    includeContentText?: boolean;
  } = {}): Promise<NoteCache[]> {
    const cutoff = now - coldDays * 24 * 60 * 60 * 1000;
    const columns = includeContentText ? NOTE_LIST_COLUMNS_WITH_TEXT : NOTE_LIST_COLUMNS;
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
      content_text?: string;
      list_position: string | null;
      folder_list_position: string | null;
      headings_json: string | null;
    }>(
      `SELECT ${columns} FROM notes
       LEFT JOIN tasks ON tasks.note_id = notes.id
       WHERE notes.deleted = 0 AND tasks.note_id IS NULL AND notes.modified < ?
       ORDER BY notes.modified ASC
       LIMIT ?`,
      [cutoff, limit]
    );
    return rows.map((row) => this.mapNoteListRow(row));
  }

  async getDeletedNotes(sdId?: string, tagFilter?: TagFilter): Promise<NoteCache[]> {
    const tagSQL = buildTagFilterSQL('notes.id', tagFilter);
    const params: (string | number)[] = [];

    let sql: string;
    if (sdId) {
      sql = `SELECT notes.* FROM notes
           LEFT JOIN tasks ON tasks.note_id = notes.id
           WHERE notes.deleted = 1 AND notes.sd_id = ? AND tasks.note_id IS NULL
           ${tagSQL.clause}
           ORDER BY notes.modified DESC`;
      params.push(sdId);
    } else {
      sql = `SELECT notes.* FROM notes
           LEFT JOIN tasks ON tasks.note_id = notes.id
           WHERE notes.deleted = 1 AND tasks.note_id IS NULL
           ${tagSQL.clause}
           ORDER BY notes.modified DESC`;
    }
    params.push(...tagSQL.params);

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
      list_position: string | null;
      folder_list_position: string | null;
    }>(sql, params);

    return rows.map((row) => this.mapNoteRow(row));
  }

  /**
   * Cross-SD note migration (SQL layer).
   *
   * Creates Y (newNoteId) in targetSdId/targetFolderId copying content from X (noteId),
   * then soft-deletes X. The CRDT files are handled by CrdtMigrationService before
   * calling this method.
   *
   * @returns The newly created NoteCache for Y
   */
  async moveNoteToFolderCrossSD(
    noteId: EntityId,
    newNoteId: EntityId,
    targetFolderId: EntityId | null,
    targetSdId: EntityId
  ): Promise<NoteCache> {
    const note = await this.getNote(noteId);
    if (!note) {
      throw new Error(`Note not found: ${noteId}`);
    }

    const now = Date.now();

    // Create Y's note record in target SD (preserve created; set modified to now)
    await this.adapter.exec(
      `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        newNoteId,
        note.title,
        targetSdId,
        targetFolderId,
        note.created,
        now,
        note.pinned ? 1 : 0,
        note.contentPreview,
        note.contentText,
      ]
    );

    // FTS for Y
    await this.adapter.exec('DELETE FROM notes_fts WHERE note_id = ?', [newNoteId]);
    await this.adapter.exec('INSERT INTO notes_fts(note_id, title, content) VALUES (?, ?, ?)', [
      newNoteId,
      transformForFts(note.title),
      transformForFts(note.contentText),
    ]);

    // Soft-delete X (tombstone via SQL; CRDT tombstone already written by CrdtMigrationService)
    await this.adapter.exec('UPDATE notes SET deleted = 1, modified = ? WHERE id = ?', [
      now,
      noteId,
    ]);

    const result = await this.getNote(newNoteId);
    if (!result) {
      throw new Error('Failed to create migrated note');
    }
    return result;
  }

  async deleteNote(noteId: EntityId): Promise<void> {
    // Get the rowid before deleting
    const row = await this.adapter.get<{ rowid: number }>('SELECT rowid FROM notes WHERE id = ?', [
      noteId,
    ]);

    // Delete from notes table
    await this.adapter.exec('DELETE FROM notes WHERE id = ?', [noteId]);

    // Delete from FTS table (application-controlled since v18)
    if (row) {
      await this.adapter.exec('DELETE FROM notes_fts WHERE rowid = ?', [row.rowid]);
    }
  }

  /**
   * Store aggregated OCR/extracted text for a note and update the FTS index.
   *
   * Called by the OCR queue after processing all PDF attachments for a note.
   * Updates notes.attachment_text and refreshes notes_fts so the text is searchable.
   */
  async updateAttachmentText(noteId: EntityId, attachmentText: string): Promise<void> {
    const row = await this.adapter.get<{ rowid: number; title: string; content_text: string }>(
      'SELECT rowid, title, content_text FROM notes WHERE id = ?',
      [noteId]
    );
    if (!row) {
      console.warn('[NoteRepo] updateAttachmentText: note not found in DB:', noteId);
      return;
    }

    await this.adapter.exec('UPDATE notes SET attachment_text = ? WHERE id = ?', [
      attachmentText,
      noteId,
    ]);

    // The notes_au trigger updates notes_fts with raw values; follow up with the
    // currently-stored FTS content so link resolution and FTS transforms are preserved.
    // We read title/content from the FTS shadow to get whatever was indexed last.
    const ftsRow = await this.adapter.get<{ title: string; content: string }>(
      'SELECT title, content FROM notes_fts WHERE note_id = ?',
      [noteId]
    );
    console.log('[NoteRepo] updateAttachmentText:', {
      noteId,
      rowid: row.rowid,
      hasFtsRow: !!ftsRow,
      attachmentTextLength: attachmentText.length,
    });
    if (ftsRow) {
      await this.adapter.exec(
        'INSERT OR REPLACE INTO notes_fts(rowid, note_id, title, content, attachment_text) VALUES (?, ?, ?, ?, ?)',
        [row.rowid, noteId, ftsRow.title, ftsRow.content, attachmentText]
      );
    } else {
      // No FTS entry yet (note was inserted without FTS); create one now
      await this.adapter.exec(
        'INSERT OR REPLACE INTO notes_fts(rowid, note_id, title, content, attachment_text) VALUES (?, ?, ?, ?, ?)',
        [row.rowid, noteId, row.title, row.content_text, attachmentText]
      );
    }
  }

  /**
   * Auto-cleanup: Find notes from Recently Deleted that are older than the threshold
   * @param thresholdDays Number of days after which deleted notes should be permanently deleted (default: 30)
   * @returns Array of note IDs that should be permanently deleted
   */
  async autoCleanupDeletedNotes(thresholdDays = 30): Promise<EntityId[]> {
    const cutoffTimestamp = Date.now() - thresholdDays * 24 * 60 * 60 * 1000;

    // Find notes that are deleted and older than the threshold
    const rows = await this.adapter.all<{ id: string }>(
      'SELECT id FROM notes WHERE deleted = 1 AND modified < ?',
      [cutoffTimestamp]
    );

    const noteIds = rows.map((row) => row.id);
    return noteIds;
  }

  /**
   * Get count of non-deleted notes in a specific folder
   * @param sdId Storage directory ID
   * @param folderId Folder ID, or null for root "All Notes"
   * @returns Count of notes
   */
  async getNoteCountForFolder(sdId: string, folderId: string | null): Promise<number> {
    const row = await this.adapter.get<{ count: number }>(
      folderId === null
        ? `SELECT COUNT(*) as count FROM notes
           LEFT JOIN tasks ON tasks.note_id = notes.id
           WHERE notes.sd_id = ? AND notes.folder_id IS NULL AND notes.deleted = 0 AND tasks.note_id IS NULL`
        : `SELECT COUNT(*) as count FROM notes
           LEFT JOIN tasks ON tasks.note_id = notes.id
           WHERE notes.sd_id = ? AND notes.folder_id = ? AND notes.deleted = 0 AND tasks.note_id IS NULL`,
      folderId === null ? [sdId] : [sdId, folderId]
    );

    return row?.count ?? 0;
  }

  /**
   * Get count of all non-deleted notes in a storage directory (for "All Notes")
   * @param sdId Storage directory ID
   * @returns Count of notes
   */
  async getAllNotesCount(sdId: string): Promise<number> {
    const row = await this.adapter.get<{ count: number }>(
      `SELECT COUNT(*) as count FROM notes
       LEFT JOIN tasks ON tasks.note_id = notes.id
       WHERE notes.sd_id = ? AND notes.deleted = 0 AND tasks.note_id IS NULL`,
      [sdId]
    );

    return row?.count ?? 0;
  }

  /**
   * Get count of deleted notes in a storage directory (for "Recently Deleted")
   * @param sdId Storage directory ID
   * @returns Count of deleted notes
   */
  async getDeletedNoteCount(sdId: string): Promise<number> {
    const row = await this.adapter.get<{ count: number }>(
      `SELECT COUNT(*) as count FROM notes
       LEFT JOIN tasks ON tasks.note_id = notes.id
       WHERE notes.sd_id = ? AND notes.deleted = 1 AND tasks.note_id IS NULL`,
      [sdId]
    );

    return row?.count ?? 0;
  }

  async searchNotes(query: string, limit = 50): Promise<SearchResult[]> {
    // Check if query is a note slug pattern (e.g., "note-JVU", "note-abc123")
    const trimmedQuery = query.trim();
    if (isNoteSlugPattern(trimmedQuery)) {
      return this.searchByNoteSlug(trimmedQuery, limit, false);
    }

    // Transform special patterns in the query to match the indexed format
    // e.g., "#work" becomes "__hashtag__work", "/feature" becomes "__slash__feature"
    let transformedQuery = query;
    // Transform hashtags: #tag -> __hashtag__tag
    transformedQuery = transformedQuery.replace(/#(\w+)/g, '__hashtag__$1');
    // Transform slash commands: /command -> __slash__command (at word boundaries)
    transformedQuery = transformedQuery.replace(/(?:^|(?<=\s))\/(\w+)/g, '__slash__$1');

    // FTS5 special characters that need to be quoted (excluding # which is now transformed)
    // These characters have special meaning in FTS5 query syntax or cause parse errors
    // Includes: / . - ' , ; % ? = ` + and the original set @ : ^ $ ( ) { } [ ] \ | ! & ~ < >
    const fts5SpecialChars = /[/@:.^$(){}[\]\\|!&~<>'\-,;%?=`+]/;

    // Transform query to support prefix matching
    // For each word >=3 chars, add wildcard for prefix search
    const fts5Query = transformedQuery
      .trim()
      .split(/\s+/)
      .filter((word) => word.length > 0)
      .map((word) => {
        // If it's already a quoted phrase, keep it as is
        if (word.startsWith('"') && word.endsWith('"')) {
          return word;
        }
        // If word contains *, user wants wildcard behavior - leave unchanged
        if (word.includes('*')) {
          return word;
        }
        // If it contains special characters, quote it and add prefix wildcard for >= 3 chars
        if (fts5SpecialChars.test(word)) {
          // Escape any internal quotes and wrap in quotes
          const escaped = word.replace(/"/g, '""');
          // Add prefix wildcard for longer terms
          if (word.length >= 3) {
            return `"${escaped}"*`;
          }
          return `"${escaped}"`;
        }
        // For words >= 3 chars, add prefix wildcard
        if (word.length >= 3) {
          return `${word}*`;
        }
        // Shorter words: exact match only
        return word;
      })
      .join(' ');

    const rows = await this.adapter.all<{
      note_id: string;
      title: string;
      content: string;
      rank: number;
      folder_id: string | null;
      created: number;
      modified: number;
      sd_id: string;
    }>(
      `SELECT
        notes_fts.note_id,
        notes_fts.title,
        snippet(notes_fts, 2, '', '', '...', 32) as content,
        notes_fts.rank,
        notes.folder_id,
        notes.created,
        notes.modified,
        notes.sd_id
      FROM notes_fts
      INNER JOIN notes ON notes_fts.note_id = notes.id
      WHERE notes_fts MATCH ? AND notes.deleted = 0
      ORDER BY notes_fts.rank
      LIMIT ?`,
      [fts5Query, limit]
    );

    // Map rows to SearchResult objects
    const searchResults = rows.map((row) => ({
      noteId: row.note_id,
      title: row.title,
      snippet: row.content,
      rank: row.rank,
      folderId: row.folder_id,
      created: row.created,
      modified: row.modified,
      sdId: row.sd_id,
    }));

    // Batch resolve [[uuid]] links in titles and snippets
    const resolvedResults = await resolveLinksBatched(searchResults, async (noteIds) => {
      return this.getNotesTitlesBatch(noteIds);
    });

    return resolvedResults;
  }

  /**
   * Search notes, excluding notes that are tasks (to avoid duplicates in unified search).
   */
  async searchNotesExcludingTasks(
    query: string,
    limit = 50,
    tagFilter?: TagFilter
  ): Promise<SearchResult[]> {
    // Check if query is a note slug pattern (e.g., "note-JVU", "note-abc123")
    const trimmedQuery = query.trim();
    if (isNoteSlugPattern(trimmedQuery)) {
      return this.searchByNoteSlug(trimmedQuery, limit, true);
    }

    // Transform special patterns in the query to match the indexed format
    let transformedQuery = query;
    transformedQuery = transformedQuery.replace(/#(\w+)/g, '__hashtag__$1');
    transformedQuery = transformedQuery.replace(/(?:^|(?<=\s))\/(\w+)/g, '__slash__$1');

    const fts5SpecialChars = /[/@:.^$(){}[\]\\|!&~<>'\-,;%?=`+]/;

    const fts5Query = transformedQuery
      .trim()
      .split(/\s+/)
      .filter((word) => word.length > 0)
      .map((word) => {
        if (word.startsWith('"') && word.endsWith('"')) {
          return word;
        }
        if (word.includes('*')) {
          return word;
        }
        if (fts5SpecialChars.test(word)) {
          const escaped = word.replace(/"/g, '""');
          if (word.length >= 3) {
            return `"${escaped}"*`;
          }
          return `"${escaped}"`;
        }
        if (word.length >= 3) {
          return `${word}*`;
        }
        return word;
      })
      .join(' ');

    const tagSQL = buildTagFilterSQL('notes.id', tagFilter);

    const rows = await this.adapter.all<{
      note_id: string;
      title: string;
      content: string;
      rank: number;
      folder_id: string | null;
      created: number;
      modified: number;
      sd_id: string;
    }>(
      `SELECT
        notes_fts.note_id,
        notes_fts.title,
        snippet(notes_fts, 2, '', '', '...', 32) as content,
        notes_fts.rank,
        notes.folder_id,
        notes.created,
        notes.modified,
        notes.sd_id
      FROM notes_fts
      INNER JOIN notes ON notes_fts.note_id = notes.id
      LEFT JOIN tasks ON notes.id = tasks.note_id
      WHERE notes_fts MATCH ? AND notes.deleted = 0 AND tasks.note_id IS NULL
      ${tagSQL.clause}
      ORDER BY notes_fts.rank
      LIMIT ?`,
      [fts5Query, ...tagSQL.params, limit]
    );

    // Map rows to SearchResult objects
    const searchResults = rows.map((row) => ({
      noteId: row.note_id,
      title: row.title,
      snippet: row.content,
      rank: row.rank,
      folderId: row.folder_id,
      created: row.created,
      modified: row.modified,
      sdId: row.sd_id,
    }));

    // Batch resolve [[uuid]] links in titles and snippets
    const resolvedResults = await resolveLinksBatched(searchResults, async (noteIds) => {
      return this.getNotesTitlesBatch(noteIds);
    });

    return resolvedResults;
  }

  /**
   * Reindex all notes in the FTS5 full-text search index.
   * This is useful after changes to the indexing logic (e.g., hashtag transformation).
   * @param onProgress Optional callback for progress updates (current, total)
   */
  async reindexNotes(onProgress?: (current: number, total: number) => void): Promise<void> {
    // Get all notes (including deleted ones, so they're searchable if restored)
    const rows = await this.adapter.all<{
      id: string;
      title: string;
      content_text: string;
    }>('SELECT id, title, content_text FROM notes');

    const total = rows.length;
    if (total === 0) {
      onProgress?.(0, 0);
      return;
    }

    // Clear the FTS index
    await this.adapter.exec('DELETE FROM notes_fts');

    // Re-insert all notes with transformed hashtags
    // The trigger won't fire since we're inserting directly into notes_fts,
    // so we need to apply transform_hashtags ourselves
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      await this.adapter.exec(
        'INSERT INTO notes_fts(note_id, title, content) VALUES (?, transform_hashtags(?), transform_hashtags(?))',
        [row.id, row.title, row.content_text]
      );
      onProgress?.(i + 1, total);
    }
  }

  /**
   * Search notes by slug pattern (e.g., "note-JVU").
   * Matches notes whose compact ID starts with the given prefix.
   */
  private async searchByNoteSlug(
    query: string,
    limit: number,
    excludeTasks: boolean
  ): Promise<SearchResult[]> {
    const parsed = parseNoteSlug(query);
    if (!parsed) {
      return [];
    }

    const { partialId } = parsed;

    // Notes are stored with full EntityId format, so we need to find notes
    // where the compact ID starts with the given prefix.
    // We'll fetch all non-deleted notes and filter in JS since SQLite
    // doesn't have built-in base64url encoding functions.
    // For performance, we limit to a reasonable number and filter.

    const baseQuery = excludeTasks
      ? `SELECT notes.id, notes.title, notes.content_preview, notes.folder_id, notes.created, notes.modified, notes.sd_id
         FROM notes
         LEFT JOIN tasks ON notes.id = tasks.note_id
         WHERE notes.deleted = 0 AND tasks.note_id IS NULL
         ORDER BY notes.modified DESC`
      : `SELECT notes.id, notes.title, notes.content_preview, notes.folder_id, notes.created, notes.modified, notes.sd_id
         FROM notes
         WHERE notes.deleted = 0
         ORDER BY notes.modified DESC`;

    const rows = await this.adapter.all<{
      id: string;
      title: string;
      content_preview: string;
      folder_id: string | null;
      created: number;
      modified: number;
      sd_id: string;
    }>(baseQuery);

    const results: SearchResult[] = [];

    for (const row of rows) {
      if (results.length >= limit) break;

      try {
        // Convert note ID to compact format and check prefix match
        const compactId = normalizeUuid(row.id);
        if (compactId.toLowerCase().startsWith(partialId.toLowerCase())) {
          results.push({
            noteId: row.id,
            title: row.title,
            snippet: row.content_preview || '',
            rank: 0, // Exact match, high priority
            folderId: row.folder_id,
            created: row.created,
            modified: row.modified,
            sdId: row.sd_id,
          });
        }
      } catch {
        // Skip notes with invalid UUIDs
        continue;
      }
    }

    return results;
  }

  async getHeadingsForNote(noteId: EntityId): Promise<HeadingInfo[]> {
    const row = await this.adapter.get<{ headings_json: string | null }>(
      'SELECT headings_json FROM notes WHERE id = ?',
      [noteId]
    );
    if (!row?.headings_json) return [];
    try {
      return JSON.parse(row.headings_json);
    } catch {
      return [];
    }
  }

  /**
   * Resolve [[T:compactId|embeddedTitle]] task link syntax to "SLUG-xxx currentTitle"
   * so task slugs and current titles are indexed in FTS for Cmd-Shift-F search.
   * Falls back to embedded title if the task is not found in the database.
   */
  private async resolveTaskLinksForFts(content: string): Promise<string> {
    if (!content) return content;

    // Collect all unique compact task IDs in this content
    const taskRegex = new RegExp(TASK_LINK_PATTERN.source, 'gi');
    const matches = [...content.matchAll(taskRegex)];
    if (matches.length === 0) return content;

    const uniqueCompactIds = [...new Set(matches.map((m) => m[1] ?? ''))].filter(Boolean);

    // Batch-resolve each compact ID to { title, slugPrefix }
    const taskInfoMap = new Map<string, { title: string; slugPrefix: string }>();
    for (const compactId of uniqueCompactIds) {
      try {
        const uuid = compactToUuid(compactId);
        const row = await this.adapter.get<{ title: string; slug_prefix: string }>(
          `SELECT n.title, p.slug_prefix
           FROM notes n
           JOIN tasks t ON t.note_id = n.id
           JOIN projects p ON t.project_id = p.id
           WHERE n.id = ?`,
          [uuid]
        );
        if (row) {
          taskInfoMap.set(compactId, { title: row.title, slugPrefix: row.slug_prefix });
        }
      } catch {
        // Invalid compact ID or query error — skip, will fall back to embedded title
      }
    }

    // Replace each [[T:compactId|embeddedTitle]] with resolved text or embedded title
    return content.replace(
      new RegExp(TASK_LINK_PATTERN.source, 'gi'),
      (_match: string, compactId: string, embeddedTitle: string) => {
        const info = taskInfoMap.get(compactId);
        if (info) {
          const slug = `${info.slugPrefix}-${compactId.substring(0, 3)}`;
          return `${slug} ${info.title}`;
        }
        return embeddedTitle;
      }
    );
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
    list_position?: string | null;
    folder_list_position?: string | null;
    headings_json?: string | null;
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
      listPosition: row.list_position ?? null,
      folderListPosition: row.folder_list_position ?? null,
      headingsJson: row.headings_json ?? null,
    };
  }

  /**
   * Maps a row from a list-scope query (getNotesByFolder, getNotesBySd).
   * content_text is NOT selected in list queries — returns empty string to satisfy
   * the NoteCache type while avoiding the I/O cost of loading full note content
   * for every item in the list.
   */
  /**
   * Get content_text for all non-deleted notes in a folder (excluding tasks).
   * Used for folder word count — avoids loading the full NoteCache for each note.
   */
  async getNoteContentTextsByFolder(folderId: string, sdId: string): Promise<string[]> {
    const rows = await this.adapter.all<{ content_text: string }>(
      `SELECT notes.content_text FROM notes
       LEFT JOIN tasks ON tasks.note_id = notes.id
       WHERE notes.folder_id = ? AND notes.deleted = 0 AND notes.sd_id = ? AND tasks.note_id IS NULL`,
      [folderId, sdId]
    );
    return rows.map((r) => r.content_text ?? '');
  }

  async getAllNoteContentTextsBySd(sdId: string): Promise<string[]> {
    const rows = await this.adapter.all<{ content_text: string }>(
      `SELECT notes.content_text FROM notes
       LEFT JOIN tasks ON tasks.note_id = notes.id
       WHERE notes.sd_id = ? AND notes.deleted = 0 AND tasks.note_id IS NULL`,
      [sdId]
    );
    return rows.map((r) => r.content_text ?? '');
  }

  private mapNoteListRow(row: {
    id: string;
    title: string;
    sd_id: string;
    folder_id: string | null;
    created: number;
    modified: number;
    deleted: number;
    pinned: number;
    content_preview: string;
    content_text?: string;
    list_position?: string | null;
    folder_list_position?: string | null;
    headings_json?: string | null;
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
      // Only loaded when includeContentText is requested; otherwise use getNote() for full content.
      contentText: row.content_text ?? '',
      listPosition: row.list_position ?? null,
      folderListPosition: row.folder_list_position ?? null,
      headingsJson: row.headings_json ?? null,
    };
  }
}
