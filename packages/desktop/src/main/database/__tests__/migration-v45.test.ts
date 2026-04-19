/**
 * Migration v44 -> v45 Tests
 *
 * Tests that:
 * - attachments table gains dois column (TEXT, nullable)
 * - setAttachmentDois stores/clears DOI arrays as JSON
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v44 -> v45', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version 45', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(45);
  });

  describe('attachments table', () => {
    it('should have dois column', async () => {
      const columns = await adapter.all<{ name: string; type: string }>(
        "PRAGMA table_info('attachments')"
      );
      const col = columns.find((c) => c.name === 'dois');
      expect(col).toBeDefined();
      expect(col!.type).toBe('TEXT');
    });

    it('should default dois to null', async () => {
      await adapter.exec(
        `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'Test SD', 1000, 0)`
      );
      await adapter.exec(
        `INSERT INTO attachments (id, sd_id, filename, mime_type, type, size, created)
         VALUES ('att-1', 'sd-1', 'doc.pdf', 'application/pdf', 'pdf', 1024, 1000)`
      );
      const row = await adapter.get<{ dois: string | null }>(
        `SELECT dois FROM attachments WHERE id = 'att-1'`
      );
      expect(row).not.toBeNull();
      expect(row!.dois).toBeNull();
    });
  });

  describe('setAttachmentDois', () => {
    beforeEach(async () => {
      await adapter.exec(
        `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'SD', 1000, 0)`
      );
      await adapter.exec(
        `INSERT INTO attachments (id, sd_id, filename, mime_type, type, size, created)
         VALUES ('att-1', 'sd-1', 'paper.pdf', 'application/pdf', 'pdf', 2048, 1000)`
      );
    });

    it('stores a DOI array as JSON', async () => {
      await ctx.db.setAttachmentDois('att-1', ['10.1234/test.2024', '10.5678/other.2023']);
      const row = await adapter.get<{ dois: string | null }>(
        `SELECT dois FROM attachments WHERE id = 'att-1'`
      );
      expect(row!.dois).toBe('["10.1234/test.2024","10.5678/other.2023"]');
    });

    it('stores null to clear DOIs', async () => {
      // First set some DOIs
      await ctx.db.setAttachmentDois('att-1', ['10.1234/test.2024']);
      // Then clear them
      await ctx.db.setAttachmentDois('att-1', null);
      const row = await adapter.get<{ dois: string | null }>(
        `SELECT dois FROM attachments WHERE id = 'att-1'`
      );
      expect(row!.dois).toBeNull();
    });

    it('stores an empty array as JSON', async () => {
      await ctx.db.setAttachmentDois('att-1', []);
      const row = await adapter.get<{ dois: string | null }>(
        `SELECT dois FROM attachments WHERE id = 'att-1'`
      );
      expect(row!.dois).toBe('[]');
    });
  });
});
