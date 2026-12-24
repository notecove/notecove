/**
 * Migration v43 -> v44 Tests
 *
 * Tests that:
 * - notes table gains attachment_text column
 * - attachments table gains extracted_text column
 * - notes_fts virtual table gains attachment_text column
 * - FTS triggers include attachment_text
 * - FTS search works with attachment_text content
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v43 -> v44', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version at least 44', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(44);
  });

  describe('notes table', () => {
    it('should have attachment_text column', async () => {
      const columns = await adapter.all<{ name: string; type: string; dflt_value: string | null }>(
        "PRAGMA table_info('notes')"
      );
      const col = columns.find((c) => c.name === 'attachment_text');
      expect(col).toBeDefined();
      expect(col!.type).toBe('TEXT');
    });

    it('should default attachment_text to empty string', async () => {
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
         VALUES ('note-1', 'Test', 'sd-1', null, 1000, 1000, 0, 0, '', 'content')`
      );
      const row = await adapter.get<{ attachment_text: string }>(
        `SELECT attachment_text FROM notes WHERE id = 'note-1'`
      );
      expect(row).not.toBeNull();
      expect(row!.attachment_text).toBe('');
    });
  });

  describe('attachments table', () => {
    it('should have extracted_text column', async () => {
      const columns = await adapter.all<{ name: string; type: string }>(
        "PRAGMA table_info('attachments')"
      );
      const col = columns.find((c) => c.name === 'extracted_text');
      expect(col).toBeDefined();
      expect(col!.type).toBe('TEXT');
    });

    it('should allow null extracted_text', async () => {
      // Need a storage_dir to satisfy the FK
      await adapter.exec(
        `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'Test SD', 1000, 0)`
      );
      await adapter.exec(
        `INSERT INTO attachments (id, sd_id, filename, mime_type, type, size, created)
         VALUES ('att-1', 'sd-1', 'doc.pdf', 'application/pdf', 'pdf', 1024, 1000)`
      );
      const row = await adapter.get<{ extracted_text: string | null }>(
        `SELECT extracted_text FROM attachments WHERE id = 'att-1'`
      );
      expect(row).not.toBeNull();
      expect(row!.extracted_text).toBeNull();
    });
  });

  describe('notes_fts virtual table', () => {
    it('should include attachment_text in its definition', async () => {
      const result = await adapter.get<{ sql: string }>(
        `SELECT sql FROM sqlite_master WHERE type='table' AND name='notes_fts'`
      );
      expect(result).not.toBeNull();
      expect(result!.sql.toLowerCase()).toContain('attachment_text');
    });

    it('should index attachment_text so searches find it', async () => {
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text, attachment_text)
         VALUES ('note-1', 'Research Note', 'sd-1', null, 1000, 1000, 0, 0, '', '', 'quantum entanglement measurement')`
      );

      const results = await adapter.all<{ note_id: string }>(
        `SELECT notes_fts.note_id FROM notes_fts
         INNER JOIN notes ON notes_fts.note_id = notes.id
         WHERE notes_fts MATCH 'entanglement'`
      );
      expect(results).toHaveLength(1);
      expect(results[0]!.note_id).toBe('note-1');
    });

    it('should update attachment_text in FTS when note is updated', async () => {
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text, attachment_text)
         VALUES ('note-1', 'Research Note', 'sd-1', null, 1000, 1000, 0, 0, '', '', '')`
      );

      // Initial search should not find anything
      const before = await adapter.all<{ note_id: string }>(
        `SELECT notes_fts.note_id FROM notes_fts
         INNER JOIN notes ON notes_fts.note_id = notes.id
         WHERE notes_fts MATCH 'superconductivity'`
      );
      expect(before).toHaveLength(0);

      await adapter.exec(
        `UPDATE notes SET attachment_text = 'superconductivity paper abstract' WHERE id = 'note-1'`
      );

      const after = await adapter.all<{ note_id: string }>(
        `SELECT notes_fts.note_id FROM notes_fts
         INNER JOIN notes ON notes_fts.note_id = notes.id
         WHERE notes_fts MATCH 'superconductivity'`
      );
      expect(after).toHaveLength(1);
    });

    it('should remove from FTS when note is deleted', async () => {
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text, attachment_text)
         VALUES ('note-1', 'Test', 'sd-1', null, 1000, 1000, 0, 0, '', '', 'polarization optics laser')`
      );

      const before = await adapter.all<{ rowid: number }>(
        `SELECT rowid FROM notes_fts WHERE notes_fts MATCH 'polarization'`
      );
      expect(before).toHaveLength(1);

      await adapter.exec(`DELETE FROM notes WHERE id = 'note-1'`);

      const after = await adapter.all<{ rowid: number }>(
        `SELECT rowid FROM notes_fts WHERE notes_fts MATCH 'polarization'`
      );
      expect(after).toHaveLength(0);
    });
  });
});
