/**
 * Migration v36 -> v37 Tests
 *
 * Tests that the note_section_embeddings table is created with correct schema.
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v36 -> v37', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version at least 37', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(37);
  });

  describe('note_section_embeddings table', () => {
    it('should exist', async () => {
      const tables = await adapter.all<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='note_section_embeddings'"
      );
      expect(tables).toHaveLength(1);
    });

    it('should have the correct columns', async () => {
      const columns = await adapter.all<{ name: string; type: string }>(
        "PRAGMA table_info('note_section_embeddings')"
      );
      const columnNames = columns.map((c) => c.name);
      expect(columnNames).toContain('id');
      expect(columnNames).toContain('note_id');
      expect(columnNames).toContain('sd_id');
      expect(columnNames).toContain('heading');
      expect(columnNames).toContain('heading_id');
      expect(columnNames).toContain('section_index');
      expect(columnNames).toContain('content_hash');
      expect(columnNames).toContain('model_version');
      expect(columnNames).toContain('embedding');
      expect(columnNames).toContain('embedded_at');
    });

    it('should have indexes on note_id, sd_id, content_hash, model_version', async () => {
      const indexes = await adapter.all<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='note_section_embeddings'"
      );
      const indexNames = indexes.map((i) => i.name);
      expect(indexNames).toContain('idx_nse_note_id');
      expect(indexNames).toContain('idx_nse_sd_id');
      expect(indexNames).toContain('idx_nse_content_hash');
      expect(indexNames).toContain('idx_nse_model_version');
    });

    it('should accept embedding inserts with Float32Array buffer', async () => {
      // Insert a note first (foreign key not enforced for this table, but good practice)
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['note-1', 'Test Note', 'sd-1', null, Date.now(), Date.now(), 0, 0, '', 'test content']
      );

      const embedding = new Float32Array(384);
      embedding[0] = 0.5;
      embedding[1] = -0.3;

      await adapter.exec(
        `INSERT INTO note_section_embeddings (id, note_id, sd_id, heading, heading_id, section_index, content_hash, model_version, embedding, embedded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'emb-1',
          'note-1',
          'sd-1',
          'Introduction',
          'introduction',
          0,
          'abc123',
          'all-MiniLM-L6-v2',
          Buffer.from(embedding.buffer),
          Date.now(),
        ]
      );

      const result = await adapter.get<{ id: string; note_id: string }>(
        'SELECT id, note_id FROM note_section_embeddings WHERE id = ?',
        ['emb-1']
      );
      expect(result).not.toBeNull();
      expect(result!.note_id).toBe('note-1');
    });
  });
});
