/**
 * Database Folders Tests
 *
 * Tests for folder cache operations.
 * Extracted from database.test.ts for modularity.
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */

import {
  createTestDatabase,
  cleanupTestDatabase,
  createTestFolder,
  type TestDatabaseContext,
  type UUID,
} from './test-utils';

describe('SqliteDatabase - Folders', () => {
  let ctx: TestDatabaseContext;

  beforeEach(async () => {
    ctx = await createTestDatabase();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  describe('Folder cache operations', () => {
    it('should upsert a folder', async () => {
      const testFolder = createTestFolder();
      await ctx.db.upsertFolder(testFolder);
      const retrieved = await ctx.db.getFolder(testFolder.id);
      expect(retrieved).toEqual(testFolder);
    });

    it('should get folders by SD', async () => {
      const testFolder = createTestFolder();
      await ctx.db.upsertFolder(testFolder);
      await ctx.db.upsertFolder(createTestFolder({ id: 'folder-2' as UUID, sdId: 'sd-2' }));

      const folders = await ctx.db.getFoldersBySd('sd-1');
      expect(folders).toHaveLength(1);
      expect(folders[0]!.id).toBe(testFolder.id);
    });

    it('should get root folders', async () => {
      const testFolder = createTestFolder();
      await ctx.db.upsertFolder(testFolder);
      await ctx.db.upsertFolder(
        createTestFolder({ id: 'folder-2' as UUID, parentId: 'folder-1' as UUID })
      );

      const roots = await ctx.db.getRootFolders('sd-1');
      expect(roots).toHaveLength(1);
      expect(roots[0]!.id).toBe(testFolder.id);
    });

    it('should get child folders', async () => {
      const testFolder = createTestFolder();
      await ctx.db.upsertFolder(testFolder);
      const child = createTestFolder({ id: 'folder-2' as UUID, parentId: testFolder.id });
      await ctx.db.upsertFolder(child);

      const children = await ctx.db.getChildFolders(testFolder.id);
      expect(children).toHaveLength(1);
      expect(children[0]!.id).toBe('folder-2');
    });

    it('should delete a folder', async () => {
      const testFolder = createTestFolder();
      await ctx.db.upsertFolder(testFolder);
      await ctx.db.deleteFolder(testFolder.id);

      const retrieved = await ctx.db.getFolder(testFolder.id);
      expect(retrieved).toBeNull();
    });
  });
});
