/**
 * Attachment browse/search tests (real SQLite, no mocks)
 *
 * Covers SqliteDatabase.browseAttachments(): cross-SD listing, type/SD filters,
 * sorting, pagination, FTS search (incl. parent note title), and exclusion of
 * soft-deleted attachments and attachments owned by deleted notes.
 */

import {
  createTestDatabase,
  cleanupTestDatabase,
  createTestNote,
  type TestDatabaseContext,
} from './test-utils';
import type { AttachmentCache, DatabaseAdapter, EntityId } from '@notecove/shared';

/** Live note owning attachments by default, so fixtures aren't hidden as ownerless */
const DEFAULT_OWNER = 'note-default-owner';

function att(overrides: Partial<AttachmentCache> & { id: string }): AttachmentCache {
  return {
    sdId: 'sd-1',
    itemId: DEFAULT_OWNER,
    filename: `${overrides.id}.png`,
    mimeType: 'image/png',
    type: 'image',
    size: 100,
    created: 1000,
    deletedAt: null,
    width: null,
    height: null,
    pageCount: null,
    pdfTitle: null,
    pdfAuthor: null,
    duration: null,
    codec: null,
    ...overrides,
  };
}

describe('SqliteDatabase.browseAttachments', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  const ids = async (query: Parameters<typeof ctx.db.browseAttachments>[0] = {}) =>
    (await ctx.db.browseAttachments(query)).items.map((i) => i.id);

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    await adapter.exec(
      `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES
        ('sd-1', '/tmp/sd-1', 'Work', 1000, 0),
        ('sd-2', '/tmp/sd-2', 'Personal', 1000, 0)`
    );
    await ctx.db.upsertNote(
      createTestNote({
        id: DEFAULT_OWNER as EntityId,
        title: 'Fixture',
        sdId: 'sd-1',
        folderId: null,
      })
    );
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  describe('listing', () => {
    it('lists attachments from all SDs, newest first by default, with SD name', async () => {
      await ctx.db.upsertAttachment(att({ id: 'a', sdId: 'sd-1', created: 1000 }));
      await ctx.db.upsertAttachment(att({ id: 'b', sdId: 'sd-2', created: 3000 }));
      await ctx.db.upsertAttachment(att({ id: 'c', sdId: 'sd-1', created: 2000 }));

      const result = await ctx.db.browseAttachments({});

      expect(result.items.map((i) => i.id)).toEqual(['b', 'c', 'a']);
      expect(result.total).toBe(3);
      expect(result.items[0]!.sdName).toBe('Personal');
      expect(result.items[1]!.sdName).toBe('Work');
    });

    it('excludes soft-deleted attachments', async () => {
      await ctx.db.upsertAttachment(att({ id: 'live' }));
      await ctx.db.upsertAttachment(att({ id: 'dead', deletedAt: 5000 }));

      const result = await ctx.db.browseAttachments({});
      expect(result.items.map((i) => i.id)).toEqual(['live']);
      expect(result.total).toBe(1);
    });

    it('returns an empty result when there are no attachments', async () => {
      expect(await ctx.db.browseAttachments({})).toEqual({ items: [], total: 0 });
    });
  });

  describe('owner handling', () => {
    beforeEach(async () => {
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-live' as EntityId,
          title: 'Live Note',
          sdId: 'sd-1',
          folderId: null,
        })
      );
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-dead' as EntityId,
          title: 'Trashed Note',
          sdId: 'sd-1',
          folderId: null,
          deleted: true,
        })
      );
    });

    it('includes the owner title for attachments with a live owner', async () => {
      await ctx.db.upsertAttachment(att({ id: 'a', itemId: 'note-live' }));
      const result = await ctx.db.browseAttachments({});
      expect(result.items[0]!.ownerTitle).toBe('Live Note');
    });

    it('excludes attachments whose owning note is deleted', async () => {
      await ctx.db.upsertAttachment(att({ id: 'a', itemId: 'note-live' }));
      await ctx.db.upsertAttachment(att({ id: 'b', itemId: 'note-dead' }));
      const result = await ctx.db.browseAttachments({});
      expect(result.items.map((i) => i.id)).toEqual(['a']);
      expect(result.total).toBe(1);
    });

    it('includes legacy images with null itemId and a null ownerTitle', async () => {
      await ctx.db.upsertAttachment(att({ id: 'legacy', type: 'image', itemId: null }));
      const result = await ctx.db.browseAttachments({});
      expect(result.items.map((i) => i.id)).toEqual(['legacy']);
      expect(result.items[0]!.ownerTitle).toBeNull();
    });

    it('excludes non-image attachments with null itemId (no way to locate the file)', async () => {
      await ctx.db.upsertAttachment(
        att({ id: 'pdf', type: 'pdf', mimeType: 'application/pdf', itemId: null })
      );
      const result = await ctx.db.browseAttachments({});
      expect(result.items).toEqual([]);
      expect(result.total).toBe(0);
    });

    it('excludes attachments whose owner row does not exist locally (stale rows)', async () => {
      await ctx.db.upsertAttachment(att({ id: 'a', itemId: 'note-live' }));
      await ctx.db.upsertAttachment(att({ id: 'stale', itemId: 'note-gone' }));
      const result = await ctx.db.browseAttachments({});
      expect(result.items.map((i) => i.id)).toEqual(['a']);
      expect(result.total).toBe(1);
    });
  });

  describe('owner type', () => {
    beforeEach(async () => {
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-plain' as EntityId,
          title: 'Plain',
          sdId: 'sd-1',
          folderId: null,
        })
      );
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-task' as EntityId,
          title: 'A Task',
          sdId: 'sd-1',
          folderId: null,
        })
      );
      await adapter.exec(
        `INSERT INTO projects (id, name, slug_prefix, sd_id, default_folder_id, created, modified, deleted)
         VALUES ('proj-1', 'P', 'p', 'sd-1', NULL, 1, 1, 0)`
      );
      await adapter.exec(
        `INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified)
         VALUES ('note-task', 'proj-1', 'todo', 3, 1, 1)`
      );
    });

    it("is 'note' for note-owned, 'task' for task-owned and null without an owner", async () => {
      await ctx.db.upsertAttachment(att({ id: 'n', itemId: 'note-plain', created: 3 }));
      await ctx.db.upsertAttachment(att({ id: 't', itemId: 'note-task', created: 2 }));
      await ctx.db.upsertAttachment(att({ id: 'o', itemId: null, created: 1 }));

      const result = await ctx.db.browseAttachments({});
      const byId = Object.fromEntries(result.items.map((i) => [i.id, i.ownerType]));
      expect(byId).toEqual({ n: 'note', t: 'task', o: null });
    });
  });

  describe('filters', () => {
    beforeEach(async () => {
      await ctx.db.upsertAttachment(att({ id: 'img', type: 'image', sdId: 'sd-1', created: 4 }));
      await ctx.db.upsertAttachment(
        att({ id: 'pdf', type: 'pdf', mimeType: 'application/pdf', sdId: 'sd-1', created: 3 })
      );
      await ctx.db.upsertAttachment(
        att({ id: 'vid', type: 'video', mimeType: 'video/mp4', sdId: 'sd-2', created: 2 })
      );
      await ctx.db.upsertAttachment(
        att({ id: 'file', type: 'file', mimeType: 'text/plain', sdId: 'sd-2', created: 1 })
      );
    });

    it('filters by a single type', async () => {
      expect(await ids({ types: ['pdf'] })).toEqual(['pdf']);
    });

    it('filters by multiple types', async () => {
      expect(await ids({ types: ['image', 'video'] })).toEqual(['img', 'vid']);
    });

    it('treats an empty types array as no type filter', async () => {
      expect(await ids({ types: [] })).toHaveLength(4);
    });

    it('filters by SD', async () => {
      expect(await ids({ sdId: 'sd-2' })).toEqual(['vid', 'file']);
    });

    it('combines type and SD filters', async () => {
      expect(await ids({ sdId: 'sd-1', types: ['pdf', 'video'] })).toEqual(['pdf']);
    });

    it('reports total for the filtered set', async () => {
      const result = await ctx.db.browseAttachments({ sdId: 'sd-2' });
      expect(result.total).toBe(2);
    });
  });

  describe('sorting', () => {
    beforeEach(async () => {
      await ctx.db.upsertAttachment(
        att({ id: '1', filename: 'banana.png', size: 300, created: 10, type: 'image' })
      );
      await ctx.db.upsertAttachment(
        att({ id: '2', filename: 'Apple.pdf', size: 100, created: 30, type: 'pdf' })
      );
      await ctx.db.upsertAttachment(
        att({ id: '3', filename: 'cherry.mp4', size: 200, created: 20, type: 'video' })
      );
    });

    it('sorts by name case-insensitively', async () => {
      expect(await ids({ sortBy: 'name', sortDir: 'asc' })).toEqual(['2', '1', '3']);
      expect(await ids({ sortBy: 'name', sortDir: 'desc' })).toEqual(['3', '1', '2']);
    });

    it('sorts by created', async () => {
      expect(await ids({ sortBy: 'created', sortDir: 'asc' })).toEqual(['1', '3', '2']);
      expect(await ids({ sortBy: 'created', sortDir: 'desc' })).toEqual(['2', '3', '1']);
    });

    it('sorts by size', async () => {
      expect(await ids({ sortBy: 'size', sortDir: 'asc' })).toEqual(['2', '3', '1']);
      expect(await ids({ sortBy: 'size', sortDir: 'desc' })).toEqual(['1', '3', '2']);
    });

    it('sorts by type, then name', async () => {
      expect(await ids({ sortBy: 'type', sortDir: 'asc' })).toEqual(['1', '2', '3']);
    });

    it('defaults to created descending', async () => {
      expect(await ids({})).toEqual(['2', '3', '1']);
    });
  });

  describe('pagination', () => {
    beforeEach(async () => {
      for (let i = 1; i <= 5; i++) {
        await ctx.db.upsertAttachment(att({ id: `p${i}`, created: i * 100 }));
      }
    });

    it('applies limit and offset while total reflects the full set', async () => {
      const page1 = await ctx.db.browseAttachments({ limit: 2, offset: 0 });
      expect(page1.items.map((i) => i.id)).toEqual(['p5', 'p4']);
      expect(page1.total).toBe(5);

      const page2 = await ctx.db.browseAttachments({ limit: 2, offset: 2 });
      expect(page2.items.map((i) => i.id)).toEqual(['p3', 'p2']);

      const page3 = await ctx.db.browseAttachments({ limit: 2, offset: 4 });
      expect(page3.items.map((i) => i.id)).toEqual(['p1']);
      expect(page3.total).toBe(5);
    });
  });

  describe('search', () => {
    beforeEach(async () => {
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-trip' as EntityId,
          title: 'Hawaii Vacation Plans',
          sdId: 'sd-1',
          folderId: null,
        })
      );
      await ctx.db.upsertAttachment(att({ id: 'a1', filename: 'invoice-march.pdf', type: 'pdf' }));
      await ctx.db.upsertAttachment(
        att({
          id: 'a2',
          filename: 'scan0001.pdf',
          type: 'pdf',
          pdfTitle: 'Tax Return 2025',
          pdfAuthor: 'Alice Accountant',
        })
      );
      await ctx.db.upsertAttachment(att({ id: 'a3', filename: 'beach.jpg', itemId: 'note-trip' }));
      await ctx.db.upsertAttachment(att({ id: 'a4', filename: 'unrelated.png' }));
      await ctx.db.setExtractedText('a2', 'deductions for the zeppelin hangar');
    });

    it('matches filename', async () => {
      expect(await ids({ search: 'invoice' })).toEqual(['a1']);
    });

    it('matches filename prefixes while typing', async () => {
      expect(await ids({ search: 'inv' })).toEqual(['a1']);
    });

    it('matches PDF title and author', async () => {
      expect(await ids({ search: 'tax' })).toEqual(['a2']);
      expect(await ids({ search: 'accountant' })).toEqual(['a2']);
    });

    it('matches PDF extracted text', async () => {
      expect(await ids({ search: 'zeppelin' })).toEqual(['a2']);
    });

    it('matches the owning note title', async () => {
      expect(await ids({ search: 'hawaii' })).toEqual(['a3']);
    });

    it('does not go stale when the owning note is renamed', async () => {
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-trip' as EntityId,
          title: 'Iceland Itinerary',
          sdId: 'sd-1',
          folderId: null,
        })
      );
      expect(await ids({ search: 'hawaii' })).toEqual([]);
      expect(await ids({ search: 'iceland' })).toEqual(['a3']);
    });

    it('requires every term to match (AND)', async () => {
      expect(await ids({ search: 'tax zeppelin' })).toEqual(['a2']);
      expect(await ids({ search: 'tax invoice' })).toEqual([]);
    });

    it('is case-insensitive', async () => {
      expect(await ids({ search: 'INVOICE' })).toEqual(['a1']);
    });

    it('treats blank search as no search', async () => {
      expect(await ids({ search: '   ' })).toHaveLength(4);
    });

    it.each([
      '"',
      '"foo',
      'AND',
      'foo OR',
      '(',
      ')',
      '*',
      'a:b',
      "it's",
      '100%',
      'under_score',
      '-x',
    ])('does not throw on special input %p', async (search) => {
      await expect(ctx.db.browseAttachments({ search })).resolves.toBeDefined();
    });

    it('combines search with type and SD filters', async () => {
      expect(await ids({ search: 'tax', types: ['image'] })).toEqual([]);
      expect(await ids({ search: 'tax', types: ['pdf'], sdId: 'sd-1' })).toEqual(['a2']);
      expect(await ids({ search: 'tax', sdId: 'sd-2' })).toEqual([]);
    });

    it('does not return soft-deleted attachments from search', async () => {
      await ctx.db.markAttachmentDeleted('a1');
      expect(await ids({ search: 'invoice' })).toEqual([]);
    });

    it('total reflects the full matching set when paginated', async () => {
      const result = await ctx.db.browseAttachments({ search: 'pdf', limit: 1 });
      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(2);
    });
  });
});
