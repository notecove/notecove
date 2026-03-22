/**
 * Database Folders Tests
 *
 * Tests for folder cache operations.
 * Extracted from database.test.ts for modularity.
 */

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

  describe('getVisibleFoldersBySd', () => {
    it('should return non-deleted root folders', async () => {
      await ctx.db.upsertFolder(createTestFolder({ id: 'f1' as UUID, name: 'A', order: 0 }));
      await ctx.db.upsertFolder(createTestFolder({ id: 'f2' as UUID, name: 'B', order: 1 }));

      const visible = await ctx.db.getVisibleFoldersBySd('sd-1');
      expect(visible.map((f) => f.id)).toEqual(['f1', 'f2']);
    });

    it('should exclude directly deleted folders', async () => {
      await ctx.db.upsertFolder(createTestFolder({ id: 'f1' as UUID, deleted: false }));
      await ctx.db.upsertFolder(createTestFolder({ id: 'f2' as UUID, deleted: true }));

      const visible = await ctx.db.getVisibleFoldersBySd('sd-1');
      expect(visible.map((f) => f.id)).toEqual(['f1']);
    });

    it('should exclude orphaned folders (children of deleted parents)', async () => {
      // Parent is deleted
      await ctx.db.upsertFolder(
        createTestFolder({ id: 'parent' as UUID, deleted: true, order: 0 })
      );
      // Child is not deleted but parent is — orphaned
      await ctx.db.upsertFolder(
        createTestFolder({
          id: 'child' as UUID,
          parentId: 'parent' as UUID,
          deleted: false,
          order: 0,
        })
      );

      const visible = await ctx.db.getVisibleFoldersBySd('sd-1');
      expect(visible).toHaveLength(0);
    });

    it('should include children of non-deleted parents', async () => {
      await ctx.db.upsertFolder(
        createTestFolder({ id: 'parent' as UUID, deleted: false, order: 0 })
      );
      await ctx.db.upsertFolder(
        createTestFolder({
          id: 'child' as UUID,
          parentId: 'parent' as UUID,
          deleted: false,
          order: 0,
        })
      );

      const visible = await ctx.db.getVisibleFoldersBySd('sd-1');
      expect(visible.map((f) => f.id).sort()).toEqual(['child', 'parent']);
    });

    it('should exclude deeply orphaned folders (grandchild of deleted ancestor)', async () => {
      await ctx.db.upsertFolder(
        createTestFolder({ id: 'grandparent' as UUID, deleted: true, order: 0 })
      );
      await ctx.db.upsertFolder(
        createTestFolder({
          id: 'parent' as UUID,
          parentId: 'grandparent' as UUID,
          deleted: false,
          order: 0,
        })
      );
      await ctx.db.upsertFolder(
        createTestFolder({
          id: 'child' as UUID,
          parentId: 'parent' as UUID,
          deleted: false,
          order: 0,
        })
      );

      const visible = await ctx.db.getVisibleFoldersBySd('sd-1');
      expect(visible).toHaveLength(0);
    });

    it('should only return folders for the requested SD', async () => {
      await ctx.db.upsertFolder(createTestFolder({ id: 'f1' as UUID, sdId: 'sd-1' }));
      await ctx.db.upsertFolder(createTestFolder({ id: 'f2' as UUID, sdId: 'sd-2' }));

      const visible = await ctx.db.getVisibleFoldersBySd('sd-1');
      expect(visible.map((f) => f.id)).toEqual(['f1']);
    });

    it('should return folders sorted by order then name', async () => {
      await ctx.db.upsertFolder(createTestFolder({ id: 'f3' as UUID, name: 'C', order: 2 }));
      await ctx.db.upsertFolder(createTestFolder({ id: 'f1' as UUID, name: 'A', order: 0 }));
      await ctx.db.upsertFolder(createTestFolder({ id: 'f2' as UUID, name: 'B', order: 1 }));

      const visible = await ctx.db.getVisibleFoldersBySd('sd-1');
      expect(visible.map((f) => f.id)).toEqual(['f1', 'f2', 'f3']);
    });
  });

  describe('getDescendants', () => {
    it('should return all non-deleted descendants', async () => {
      await ctx.db.upsertFolder(createTestFolder({ id: 'root' as UUID, order: 0 }));
      await ctx.db.upsertFolder(
        createTestFolder({ id: 'child1' as UUID, parentId: 'root' as UUID, order: 0 })
      );
      await ctx.db.upsertFolder(
        createTestFolder({ id: 'child2' as UUID, parentId: 'root' as UUID, order: 1 })
      );
      await ctx.db.upsertFolder(
        createTestFolder({ id: 'grandchild' as UUID, parentId: 'child1' as UUID, order: 0 })
      );

      const descendants = await ctx.db.getDescendants('root' as UUID);
      expect(descendants.map((f) => f.id).sort()).toEqual(['child1', 'child2', 'grandchild']);
    });

    it('should return empty array for a leaf folder', async () => {
      await ctx.db.upsertFolder(createTestFolder({ id: 'leaf' as UUID }));

      const descendants = await ctx.db.getDescendants('leaf' as UUID);
      expect(descendants).toHaveLength(0);
    });

    it('should exclude deleted descendants', async () => {
      await ctx.db.upsertFolder(createTestFolder({ id: 'root' as UUID }));
      await ctx.db.upsertFolder(
        createTestFolder({ id: 'child' as UUID, parentId: 'root' as UUID, deleted: false })
      );
      await ctx.db.upsertFolder(
        createTestFolder({ id: 'deleted-child' as UUID, parentId: 'root' as UUID, deleted: true })
      );

      const descendants = await ctx.db.getDescendants('root' as UUID);
      expect(descendants.map((f) => f.id)).toEqual(['child']);
    });

    it('should not include the folder itself', async () => {
      await ctx.db.upsertFolder(createTestFolder({ id: 'root' as UUID }));

      const descendants = await ctx.db.getDescendants('root' as UUID);
      const ids = descendants.map((f) => f.id);
      expect(ids).not.toContain('root');
    });
  });
});
