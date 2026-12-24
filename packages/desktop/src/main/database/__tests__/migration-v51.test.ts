/**
 * Migration v50 -> v51 Tests
 *
 * Tests that:
 * - attachments_fts virtual table exists
 * - triggers keep attachments_fts in sync on insert/update/delete
 * - the migration backfills attachments that existed before the FTS table
 * - schema version is bumped to 51
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v50 -> v51', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    await adapter.exec(
      `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'Test SD', 1000, 0)`
    );
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  const ftsMatch = async (term: string): Promise<string[]> => {
    const rows = await adapter.all<{ attachment_id: string }>(
      `SELECT attachment_id FROM attachments_fts WHERE attachments_fts MATCH ? ORDER BY attachment_id`,
      [term]
    );
    return rows.map((r) => r.attachment_id);
  };

  it('should have schema version 51', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(51);
  });

  it('should create the attachments_fts virtual table', async () => {
    const table = await adapter.get<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE name = 'attachments_fts'`
    );
    expect(table).not.toBeNull();
  });

  describe('triggers', () => {
    it('indexes filename, pdf_title, pdf_author on insert', async () => {
      await adapter.exec(
        `INSERT INTO attachments (id, sd_id, filename, mime_type, type, size, created, pdf_title, pdf_author)
         VALUES ('att-1', 'sd-1', 'quarterly-report.pdf', 'application/pdf', 'pdf', 10, 1000, 'Budget Overview', 'Jane Doe')`
      );
      expect(await ftsMatch('quarterly')).toEqual(['att-1']);
      expect(await ftsMatch('budget')).toEqual(['att-1']);
      expect(await ftsMatch('jane')).toEqual(['att-1']);
      expect(await ftsMatch('nonexistent')).toEqual([]);
    });

    it('indexes extracted_text when it is updated later (OCR queue)', async () => {
      await adapter.exec(
        `INSERT INTO attachments (id, sd_id, filename, mime_type, type, size, created)
         VALUES ('att-1', 'sd-1', 'scan.pdf', 'application/pdf', 'pdf', 10, 1000)`
      );
      expect(await ftsMatch('zeppelin')).toEqual([]);

      await ctx.db.setExtractedText('att-1', 'the zeppelin landed at dawn');

      expect(await ftsMatch('zeppelin')).toEqual(['att-1']);
      // original columns are still indexed after the update
      expect(await ftsMatch('scan')).toEqual(['att-1']);
    });

    it('re-indexes when the filename changes and drops the old term', async () => {
      await adapter.exec(
        `INSERT INTO attachments (id, sd_id, filename, mime_type, type, size, created)
         VALUES ('att-1', 'sd-1', 'oldname.png', 'image/png', 'image', 10, 1000)`
      );
      await adapter.exec(`UPDATE attachments SET filename = 'newname.png' WHERE id = 'att-1'`);
      expect(await ftsMatch('oldname')).toEqual([]);
      expect(await ftsMatch('newname')).toEqual(['att-1']);
    });

    it('removes the FTS row when the attachment is deleted', async () => {
      await adapter.exec(
        `INSERT INTO attachments (id, sd_id, filename, mime_type, type, size, created)
         VALUES ('att-1', 'sd-1', 'gone.png', 'image/png', 'image', 10, 1000)`
      );
      await ctx.db.deleteAttachment('att-1');
      expect(await ftsMatch('gone')).toEqual([]);
    });

    it('removes FTS rows when the storage directory is deleted (cascade)', async () => {
      await adapter.exec(
        `INSERT INTO attachments (id, sd_id, filename, mime_type, type, size, created)
         VALUES ('att-1', 'sd-1', 'cascade.png', 'image/png', 'image', 10, 1000)`
      );
      await adapter.exec('PRAGMA foreign_keys = ON');
      await adapter.exec(`DELETE FROM storage_dirs WHERE id = 'sd-1'`);
      expect(await ftsMatch('cascade')).toEqual([]);
    });
  });

  describe('backfill', () => {
    it('indexes attachments that existed before the FTS table was created', async () => {
      await adapter.exec(
        `INSERT INTO attachments (id, sd_id, filename, mime_type, type, size, created, extracted_text)
         VALUES ('att-old', 'sd-1', 'legacy.pdf', 'application/pdf', 'pdf', 10, 1000, 'ancient manuscript')`
      );

      // Simulate a v50 database: drop the FTS table + triggers, then re-run the migration
      await adapter.exec('DROP TRIGGER IF EXISTS attachments_ai');
      await adapter.exec('DROP TRIGGER IF EXISTS attachments_ad');
      await adapter.exec('DROP TRIGGER IF EXISTS attachments_au');
      await adapter.exec('DROP TABLE IF EXISTS attachments_fts');
      await adapter.exec(`DELETE FROM schema_version WHERE version > 50`);

      await ctx.db.close();
      const { BetterSqliteAdapter } = await import('../adapter');
      const { SqliteDatabase } = await import('../database');
      const reopenedAdapter = new BetterSqliteAdapter(ctx.dbPath);
      ctx.db = new SqliteDatabase(reopenedAdapter);
      await ctx.db.initialize();
      adapter = ctx.db.getAdapter();

      expect(await ftsMatch('manuscript')).toEqual(['att-old']);
      expect(await ftsMatch('legacy')).toEqual(['att-old']);
    });
  });
});
