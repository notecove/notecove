/**
 * Migration v24 → v25 Tests
 *
 * Tests for smart folders schema migration:
 * - smart_folders table
 * - smart_folder_sync_state table
 * - smart_folder_item_positions table
 * - list_position column on notes table
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v24 → v25', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version 25', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(25);
  });

  it('should have SCHEMA_VERSION constant set to 25', () => {
    expect(SCHEMA_VERSION).toBe(25);
  });

  describe('smart_folders table', () => {
    it('should exist and accept inserts', async () => {
      await adapter.exec(
        `INSERT INTO smart_folders (id, sd_id, name, icon, filter_json, sort_json, created, modified)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'test-sf-id',
          'test-sd-id',
          'Test Smart Folder',
          'star',
          '{"version":1}',
          '{"field":"modified","direction":"desc"}',
          Date.now(),
          Date.now(),
        ]
      );

      const row = await adapter.get<{ id: string; name: string; deleted: number }>(
        'SELECT id, name, deleted FROM smart_folders WHERE id = ?',
        ['test-sf-id']
      );
      expect(row).not.toBeNull();
      expect(row!.name).toBe('Test Smart Folder');
      expect(row!.deleted).toBe(0);
    });

    it('should have sd_id index', async () => {
      const indexes = await adapter.all<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='smart_folders'"
      );
      const indexNames = indexes.map((i) => i.name);
      expect(indexNames).toContain('idx_smart_folders_sd_id');
    });
  });

  describe('smart_folder_sync_state table', () => {
    it('should exist and accept inserts', async () => {
      const docState = Buffer.from([1, 2, 3]);
      await adapter.exec(
        `INSERT INTO smart_folder_sync_state (sd_id, vector_clock, document_state, updated_at)
         VALUES (?, ?, ?, ?)`,
        ['test-sd-id', '{}', docState, Date.now()]
      );

      const row = await adapter.get<{ sd_id: string }>(
        'SELECT sd_id FROM smart_folder_sync_state WHERE sd_id = ?',
        ['test-sd-id']
      );
      expect(row).not.toBeNull();
      expect(row!.sd_id).toBe('test-sd-id');
    });
  });

  describe('smart_folder_item_positions table', () => {
    it('should exist and accept inserts', async () => {
      await adapter.exec(
        `INSERT INTO smart_folder_item_positions (smart_folder_id, item_id, item_type, position)
         VALUES (?, ?, ?, ?)`,
        ['sf-1', 'item-1', 'note', 'a0']
      );

      const row = await adapter.get<{ position: string }>(
        'SELECT position FROM smart_folder_item_positions WHERE smart_folder_id = ? AND item_id = ?',
        ['sf-1', 'item-1']
      );
      expect(row).not.toBeNull();
      expect(row!.position).toBe('a0');
    });

    it('should enforce composite primary key (upsert replaces)', async () => {
      await adapter.exec(
        `INSERT INTO smart_folder_item_positions (smart_folder_id, item_id, item_type, position)
         VALUES (?, ?, ?, ?)`,
        ['sf-1', 'item-1', 'note', 'a0']
      );

      // Verify the row count is 1 after insert
      const countBefore = await adapter.get<{ cnt: number }>(
        'SELECT COUNT(*) as cnt FROM smart_folder_item_positions WHERE smart_folder_id = ?',
        ['sf-1']
      );
      expect(countBefore!.cnt).toBe(1);

      // INSERT OR REPLACE with same PK should replace, not create duplicate
      await adapter.exec(
        `INSERT OR REPLACE INTO smart_folder_item_positions (smart_folder_id, item_id, item_type, position)
         VALUES (?, ?, ?, ?)`,
        ['sf-1', 'item-1', 'note', 'a1']
      );

      const countAfter = await adapter.get<{ cnt: number }>(
        'SELECT COUNT(*) as cnt FROM smart_folder_item_positions WHERE smart_folder_id = ?',
        ['sf-1']
      );
      expect(countAfter!.cnt).toBe(1);

      // Value should be updated
      const row = await adapter.get<{ position: string }>(
        'SELECT position FROM smart_folder_item_positions WHERE smart_folder_id = ? AND item_id = ?',
        ['sf-1', 'item-1']
      );
      expect(row!.position).toBe('a1');
    });

    it('should have smart_folder_id index', async () => {
      const indexes = await adapter.all<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='smart_folder_item_positions'"
      );
      const indexNames = indexes.map((i) => i.name);
      expect(indexNames).toContain('idx_smart_folder_item_positions_folder');
    });
  });

  describe('notes table list_position column', () => {
    it('should have list_position column', async () => {
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text, list_position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['note-1', 'Test', 'sd-1', null, Date.now(), Date.now(), 0, 0, 'preview', 'text', 'a0']
      );

      const row = await adapter.get<{ list_position: string | null }>(
        'SELECT list_position FROM notes WHERE id = ?',
        ['note-1']
      );
      expect(row).not.toBeNull();
      expect(row!.list_position).toBe('a0');
    });

    it('should default list_position to null', async () => {
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['note-2', 'Test', 'sd-1', null, Date.now(), Date.now(), 0, 0, 'preview', 'text']
      );

      const row = await adapter.get<{ list_position: string | null }>(
        'SELECT list_position FROM notes WHERE id = ?',
        ['note-2']
      );
      expect(row).not.toBeNull();
      expect(row!.list_position).toBeNull();
    });
  });
});
