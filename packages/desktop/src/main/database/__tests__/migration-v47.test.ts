/**
 * Migration v46 -> v47 Tests
 *
 * Tests that:
 * - attachments table gains item_id column (TEXT, nullable)
 * - upsertAttachment stores item_id
 * - getAttachmentsByItemId returns only non-deleted attachments for a given item
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v46 -> v47', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version 47', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(47);
  });

  describe('attachments table', () => {
    it('should have item_id column', async () => {
      const columns = await adapter.all<{ name: string; type: string }>(
        "PRAGMA table_info('attachments')"
      );
      const col = columns.find((c) => c.name === 'item_id');
      expect(col).toBeDefined();
      expect(col!.type).toBe('TEXT');
    });

    it('should default item_id to null', async () => {
      await adapter.exec(
        `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'Test SD', 1000, 0)`
      );
      await adapter.exec(
        `INSERT INTO attachments (id, sd_id, filename, mime_type, type, size, created)
         VALUES ('att-1', 'sd-1', 'doc.pdf', 'application/pdf', 'pdf', 1024, 1000)`
      );
      const row = await adapter.get<{ item_id: string | null }>(
        `SELECT item_id FROM attachments WHERE id = 'att-1'`
      );
      expect(row).not.toBeNull();
      expect(row!.item_id).toBeNull();
    });
  });

  describe('upsertAttachment with item_id', () => {
    beforeEach(async () => {
      await adapter.exec(
        `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'Test SD', 1000, 0)`
      );
    });

    it('stores item_id when provided', async () => {
      await ctx.db.upsertAttachment({
        id: 'att-1',
        sdId: 'sd-1',
        itemId: 'note-abc',
        filename: 'photo.jpg',
        mimeType: 'image/jpeg',
        type: 'image',
        size: 2048,
        created: 1000,
        deletedAt: null,
        width: 800,
        height: 600,
        pageCount: null,
        pdfTitle: null,
        pdfAuthor: null,
        duration: null,
        codec: null,
      });
      const row = await adapter.get<{ item_id: string | null }>(
        `SELECT item_id FROM attachments WHERE id = 'att-1'`
      );
      expect(row!.item_id).toBe('note-abc');
    });

    it('stores null item_id when not provided', async () => {
      await ctx.db.upsertAttachment({
        id: 'att-2',
        sdId: 'sd-1',
        itemId: null,
        filename: 'doc.pdf',
        mimeType: 'application/pdf',
        type: 'pdf',
        size: 4096,
        created: 1000,
        deletedAt: null,
        width: null,
        height: null,
        pageCount: 3,
        pdfTitle: null,
        pdfAuthor: null,
        duration: null,
        codec: null,
      });
      const row = await adapter.get<{ item_id: string | null }>(
        `SELECT item_id FROM attachments WHERE id = 'att-2'`
      );
      expect(row!.item_id).toBeNull();
    });
  });

  describe('getAttachmentsByItemId', () => {
    beforeEach(async () => {
      await adapter.exec(
        `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'Test SD', 1000, 0)`
      );
      // Two attachments for note-1, one for note-2, one deleted
      await adapter.exec(
        `INSERT INTO attachments (id, sd_id, item_id, filename, mime_type, type, size, created, deleted_at)
         VALUES
           ('att-a', 'sd-1', 'note-1', 'photo.jpg', 'image/jpeg', 'image', 2048, 1000, NULL),
           ('att-b', 'sd-1', 'note-1', 'doc.pdf', 'application/pdf', 'pdf', 4096, 2000, NULL),
           ('att-c', 'sd-1', 'note-2', 'video.mp4', 'video/mp4', 'video', 8192, 3000, NULL),
           ('att-d', 'sd-1', 'note-1', 'deleted.jpg', 'image/jpeg', 'image', 1024, 4000, 9999999)`
      );
    });

    it('returns all non-deleted attachments for the given item', async () => {
      const attachments = await ctx.db.getAttachmentsByItemId('note-1', 'sd-1');
      expect(attachments).toHaveLength(2);
      const ids = attachments.map((a) => a.id);
      expect(ids).toContain('att-a');
      expect(ids).toContain('att-b');
    });

    it('excludes soft-deleted attachments', async () => {
      const attachments = await ctx.db.getAttachmentsByItemId('note-1', 'sd-1');
      const ids = attachments.map((a) => a.id);
      expect(ids).not.toContain('att-d');
    });

    it('does not return attachments from other items', async () => {
      const attachments = await ctx.db.getAttachmentsByItemId('note-1', 'sd-1');
      const ids = attachments.map((a) => a.id);
      expect(ids).not.toContain('att-c');
    });

    it('returns empty array when item has no attachments', async () => {
      const attachments = await ctx.db.getAttachmentsByItemId('note-nonexistent', 'sd-1');
      expect(attachments).toHaveLength(0);
    });

    it('returns attachment with correct metadata', async () => {
      const attachments = await ctx.db.getAttachmentsByItemId('note-1', 'sd-1');
      const photo = attachments.find((a) => a.id === 'att-a')!;
      expect(photo.filename).toBe('photo.jpg');
      expect(photo.mimeType).toBe('image/jpeg');
      expect(photo.type).toBe('image');
      expect(photo.itemId).toBe('note-1');
      expect(photo.deletedAt).toBeNull();
    });
  });
});
