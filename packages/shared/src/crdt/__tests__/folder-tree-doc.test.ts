import { FolderTreeDoc } from '../folder-tree-doc.js';
import type { FolderData, EntityId } from '../../types.js';

describe('FolderTreeDoc', () => {
  const sdId = 'sd-test-123';
  const folder1: FolderData = {
    id: 'folder-1' as EntityId,
    name: 'Work',
    parentId: null,
    sdId,
    order: 0,
    deleted: false,
  };
  const folder2: FolderData = {
    id: 'folder-2' as EntityId,
    name: 'Personal',
    parentId: null,
    sdId,
    order: 1,
    deleted: false,
  };
  const folder3: FolderData = {
    id: 'folder-3' as EntityId,
    name: 'Projects',
    parentId: 'folder-1' as EntityId,
    sdId,
    order: 0,
    deleted: false,
  };

  describe('constructor', () => {
    it('should create a new FolderTreeDoc with correct GUID', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      expect(treeDoc.doc.guid).toBe(`folder-tree:${sdId}`);
      expect(treeDoc.folders).toBeDefined();

      treeDoc.destroy();
    });
  });

  describe('createFolder', () => {
    it('should create a root folder', () => {
      const treeDoc = new FolderTreeDoc(sdId);
      treeDoc.createFolder(folder1);

      const retrieved = treeDoc.getFolder(folder1.id);
      expect(retrieved).not.toBeNull();
      expect(retrieved?.name).toBe('Work');
      expect(retrieved?.parentId).toBeNull();
      expect(retrieved?.order).toBe(0);

      treeDoc.destroy();
    });

    it('should create a nested folder', () => {
      const treeDoc = new FolderTreeDoc(sdId);
      treeDoc.createFolder(folder1);
      treeDoc.createFolder(folder3);

      const retrieved = treeDoc.getFolder(folder3.id);
      expect(retrieved).not.toBeNull();
      expect(retrieved?.name).toBe('Projects');
      expect(retrieved?.parentId).toBe('folder-1');

      treeDoc.destroy();
    });
  });

  describe('updateFolder', () => {
    it('should update folder name', () => {
      const treeDoc = new FolderTreeDoc(sdId);
      treeDoc.createFolder(folder1);

      treeDoc.updateFolder(folder1.id, { name: 'Work Updated' });

      const retrieved = treeDoc.getFolder(folder1.id);
      expect(retrieved?.name).toBe('Work Updated');

      treeDoc.destroy();
    });

    it('should move folder to different parent', () => {
      const treeDoc = new FolderTreeDoc(sdId);
      treeDoc.createFolder(folder1);
      treeDoc.createFolder(folder2);
      treeDoc.createFolder(folder3);

      // Move folder3 from folder1 to folder2
      treeDoc.updateFolder(folder3.id, { parentId: folder2.id });

      const retrieved = treeDoc.getFolder(folder3.id);
      expect(retrieved?.parentId).toBe(folder2.id);

      treeDoc.destroy();
    });

    it('should update folder order', () => {
      const treeDoc = new FolderTreeDoc(sdId);
      treeDoc.createFolder(folder1);

      treeDoc.updateFolder(folder1.id, { order: 5 });

      const retrieved = treeDoc.getFolder(folder1.id);
      expect(retrieved?.order).toBe(5);

      treeDoc.destroy();
    });

    it('should throw error when updating non-existent folder', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      expect(() => {
        treeDoc.updateFolder('non-existent' as EntityId, { name: 'Test' });
      }).toThrow('Folder non-existent not found');

      treeDoc.destroy();
    });
  });

  describe('getFolder', () => {
    it('should return null for non-existent folder', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const retrieved = treeDoc.getFolder('non-existent' as EntityId);
      expect(retrieved).toBeNull();

      treeDoc.destroy();
    });
  });

  describe('getAllFolders', () => {
    it('should return empty array when no folders exist', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const folders = treeDoc.getAllFolders();
      expect(folders).toEqual([]);

      treeDoc.destroy();
    });

    it('should return all folders including deleted', () => {
      const treeDoc = new FolderTreeDoc(sdId);
      treeDoc.createFolder(folder1);
      treeDoc.createFolder(folder2);
      treeDoc.deleteFolder(folder2.id);

      const folders = treeDoc.getAllFolders();
      expect(folders).toHaveLength(2);

      treeDoc.destroy();
    });
  });

  describe('getActiveFolders', () => {
    it('should return only non-deleted folders', () => {
      const treeDoc = new FolderTreeDoc(sdId);
      treeDoc.createFolder(folder1);
      treeDoc.createFolder(folder2);
      treeDoc.deleteFolder(folder2.id);

      const folders = treeDoc.getActiveFolders();
      expect(folders).toHaveLength(1);
      expect(folders[0]?.id).toBe(folder1.id);

      treeDoc.destroy();
    });
  });

  describe('getRootFolders', () => {
    it('should return only root-level folders', () => {
      const treeDoc = new FolderTreeDoc(sdId);
      treeDoc.createFolder(folder1);
      treeDoc.createFolder(folder2);
      treeDoc.createFolder(folder3);

      const roots = treeDoc.getRootFolders();
      expect(roots).toHaveLength(2);
      expect(roots.map((f) => f.id)).toContain(folder1.id);
      expect(roots.map((f) => f.id)).toContain(folder2.id);
      expect(roots.map((f) => f.id)).not.toContain(folder3.id);

      treeDoc.destroy();
    });
  });

  describe('getChildFolders', () => {
    it('should return child folders of parent', () => {
      const treeDoc = new FolderTreeDoc(sdId);
      treeDoc.createFolder(folder1);
      treeDoc.createFolder(folder3);

      const children = treeDoc.getChildFolders(folder1.id);
      expect(children).toHaveLength(1);
      expect(children[0]?.id).toBe(folder3.id);

      treeDoc.destroy();
    });

    it('should return empty array when parent has no children', () => {
      const treeDoc = new FolderTreeDoc(sdId);
      treeDoc.createFolder(folder1);

      const children = treeDoc.getChildFolders(folder1.id);
      expect(children).toEqual([]);

      treeDoc.destroy();
    });
  });

  describe('deleteFolder', () => {
    it('should mark folder as deleted', () => {
      const treeDoc = new FolderTreeDoc(sdId);
      treeDoc.createFolder(folder1);

      treeDoc.deleteFolder(folder1.id);

      const retrieved = treeDoc.getFolder(folder1.id);
      expect(retrieved?.deleted).toBe(true);

      treeDoc.destroy();
    });
  });

  describe('CRDT synchronization', () => {
    it('should encode and apply updates', () => {
      const doc1 = new FolderTreeDoc(sdId);
      doc1.createFolder(folder1);
      doc1.createFolder(folder2);

      const update = doc1.encodeStateAsUpdate();
      expect(update).toBeInstanceOf(Uint8Array);

      const doc2 = new FolderTreeDoc(sdId);
      doc2.applyUpdate(update);

      const folders = doc2.getAllFolders();
      expect(folders).toHaveLength(2);

      doc1.destroy();
      doc2.destroy();
    });

    it('should merge concurrent folder creations', () => {
      const doc1 = new FolderTreeDoc(sdId);
      const doc2 = new FolderTreeDoc(sdId);

      // Create different folders on each instance
      doc1.createFolder(folder1);
      doc2.createFolder(folder2);

      // Sync bidirectionally
      const update1 = doc1.encodeStateAsUpdate();
      const update2 = doc2.encodeStateAsUpdate();

      doc1.applyUpdate(update2);
      doc2.applyUpdate(update1);

      // Both should have both folders
      expect(doc1.getAllFolders()).toHaveLength(2);
      expect(doc2.getAllFolders()).toHaveLength(2);

      doc1.destroy();
      doc2.destroy();
    });

    it('should handle concurrent updates to same folder', () => {
      const doc1 = new FolderTreeDoc(sdId);
      const doc2 = new FolderTreeDoc(sdId);

      // Start with same state
      doc1.createFolder(folder1);
      const initialUpdate = doc1.encodeStateAsUpdate();
      doc2.applyUpdate(initialUpdate);

      // Make different concurrent changes
      doc1.updateFolder(folder1.id, { name: 'Updated by Doc1' });
      doc2.updateFolder(folder1.id, { order: 10 });

      // Sync bidirectionally
      const update1 = doc1.encodeStateAsUpdate();
      const update2 = doc2.encodeStateAsUpdate();

      doc1.applyUpdate(update2);
      doc2.applyUpdate(update1);

      // Both should converge (last-write-wins for each field)
      const folder1State = doc1.getFolder(folder1.id);
      const folder2State = doc2.getFolder(folder1.id);

      expect(folder1State?.order).toBe(10);
      expect(folder2State?.order).toBe(10);

      doc1.destroy();
      doc2.destroy();
    });
  });

  describe('fromUpdate', () => {
    it('should create FolderTreeDoc from existing update', () => {
      const doc1 = new FolderTreeDoc(sdId);
      doc1.createFolder(folder1);
      doc1.createFolder(folder2);

      const update = doc1.encodeStateAsUpdate();
      const doc2 = FolderTreeDoc.fromUpdate(sdId, update);

      const folders = doc2.getAllFolders();
      expect(folders).toHaveLength(2);

      doc1.destroy();
      doc2.destroy();
    });
  });

  describe('reorderFolder', () => {
    it('should move folder to new position among siblings', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      // Create folders with initial order: A(0), B(1), C(2)
      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'A',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const folderB: FolderData = {
        id: 'b' as EntityId,
        name: 'B',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      };
      const folderC: FolderData = {
        id: 'c' as EntityId,
        name: 'C',
        parentId: null,
        sdId,
        order: 2,
        deleted: false,
      };

      treeDoc.createFolder(folderA);
      treeDoc.createFolder(folderB);
      treeDoc.createFolder(folderC);

      // Move C to position 0 (before A)
      treeDoc.reorderFolder('c' as EntityId, 0);

      // Should now be: C(0), A(1), B(2)
      const folders = treeDoc.getActiveFolders();
      const sorted = folders.sort((a, b) => a.order - b.order);

      expect(sorted.map((f) => f.id)).toEqual(['c', 'a', 'b']);
      expect(sorted.map((f) => f.order)).toEqual([0, 1, 2]);

      treeDoc.destroy();
    });

    it('should move folder to end position', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'A',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const folderB: FolderData = {
        id: 'b' as EntityId,
        name: 'B',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      };
      const folderC: FolderData = {
        id: 'c' as EntityId,
        name: 'C',
        parentId: null,
        sdId,
        order: 2,
        deleted: false,
      };

      treeDoc.createFolder(folderA);
      treeDoc.createFolder(folderB);
      treeDoc.createFolder(folderC);

      // Move A to position 2 (end)
      treeDoc.reorderFolder('a' as EntityId, 2);

      // Should now be: B(0), C(1), A(2)
      const folders = treeDoc.getActiveFolders();
      const sorted = folders.sort((a, b) => a.order - b.order);

      expect(sorted.map((f) => f.id)).toEqual(['b', 'c', 'a']);
      expect(sorted.map((f) => f.order)).toEqual([0, 1, 2]);

      treeDoc.destroy();
    });

    it('should move folder to middle position', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'A',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const folderB: FolderData = {
        id: 'b' as EntityId,
        name: 'B',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      };
      const folderC: FolderData = {
        id: 'c' as EntityId,
        name: 'C',
        parentId: null,
        sdId,
        order: 2,
        deleted: false,
      };

      treeDoc.createFolder(folderA);
      treeDoc.createFolder(folderB);
      treeDoc.createFolder(folderC);

      // Move C to position 1 (between A and B)
      treeDoc.reorderFolder('c' as EntityId, 1);

      // Should now be: A(0), C(1), B(2)
      const folders = treeDoc.getActiveFolders();
      const sorted = folders.sort((a, b) => a.order - b.order);

      expect(sorted.map((f) => f.id)).toEqual(['a', 'c', 'b']);
      expect(sorted.map((f) => f.order)).toEqual([0, 1, 2]);

      treeDoc.destroy();
    });

    it('should only reorder siblings with same parent', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      // Root folders
      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'A',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const folderB: FolderData = {
        id: 'b' as EntityId,
        name: 'B',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      };

      // Child folders under A
      const child1: FolderData = {
        id: 'c1' as EntityId,
        name: 'Child1',
        parentId: 'a' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };
      const child2: FolderData = {
        id: 'c2' as EntityId,
        name: 'Child2',
        parentId: 'a' as EntityId,
        sdId,
        order: 1,
        deleted: false,
      };

      treeDoc.createFolder(folderA);
      treeDoc.createFolder(folderB);
      treeDoc.createFolder(child1);
      treeDoc.createFolder(child2);

      // Move child2 to position 0 (within children of A)
      treeDoc.reorderFolder('c2' as EntityId, 0);

      // Children should be reordered: Child2(0), Child1(1)
      const children = treeDoc.getChildFolders('a' as EntityId).sort((a, b) => a.order - b.order);
      expect(children.map((f) => f.id)).toEqual(['c2', 'c1']);

      // Root folders should be unchanged: A(0), B(1)
      const roots = treeDoc.getRootFolders().sort((a, b) => a.order - b.order);
      expect(roots.map((f) => f.id)).toEqual(['a', 'b']);

      treeDoc.destroy();
    });

    it('should renumber all siblings to maintain consecutive order', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      // Create folders with non-consecutive order values (simulating gaps)
      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'A',
        parentId: null,
        sdId,
        order: 5,
        deleted: false,
      };
      const folderB: FolderData = {
        id: 'b' as EntityId,
        name: 'B',
        parentId: null,
        sdId,
        order: 10,
        deleted: false,
      };
      const folderC: FolderData = {
        id: 'c' as EntityId,
        name: 'C',
        parentId: null,
        sdId,
        order: 15,
        deleted: false,
      };

      treeDoc.createFolder(folderA);
      treeDoc.createFolder(folderB);
      treeDoc.createFolder(folderC);

      // Reorder B to position 0
      treeDoc.reorderFolder('b' as EntityId, 0);

      // All siblings should have consecutive order values starting at 0
      const folders = treeDoc.getActiveFolders().sort((a, b) => a.order - b.order);
      expect(folders.map((f) => f.order)).toEqual([0, 1, 2]);

      treeDoc.destroy();
    });

    it('should throw error when reordering non-existent folder', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      expect(() => {
        treeDoc.reorderFolder('non-existent' as EntityId, 0);
      }).toThrow('Folder non-existent not found');

      treeDoc.destroy();
    });

    it('should handle reordering with single folder (no-op)', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'A',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      treeDoc.createFolder(folderA);

      // Reorder single folder (should be a no-op but not error)
      treeDoc.reorderFolder('a' as EntityId, 0);

      const folder = treeDoc.getFolder('a' as EntityId);
      expect(folder?.order).toBe(0);

      treeDoc.destroy();
    });

    it('should clamp newIndex to valid range', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'A',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const folderB: FolderData = {
        id: 'b' as EntityId,
        name: 'B',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      };

      treeDoc.createFolder(folderA);
      treeDoc.createFolder(folderB);

      // Try to reorder to index 100 (should clamp to 1)
      treeDoc.reorderFolder('a' as EntityId, 100);

      const folders = treeDoc.getActiveFolders().sort((a, b) => a.order - b.order);
      expect(folders.map((f) => f.id)).toEqual(['b', 'a']);

      treeDoc.destroy();
    });
  });

  describe('getActiveFolders sorting', () => {
    it('should return folders sorted by order field', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      // Create folders in non-sorted order
      const folderC: FolderData = {
        id: 'c' as EntityId,
        name: 'C',
        parentId: null,
        sdId,
        order: 2,
        deleted: false,
      };
      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'A',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const folderB: FolderData = {
        id: 'b' as EntityId,
        name: 'B',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      };

      treeDoc.createFolder(folderC);
      treeDoc.createFolder(folderA);
      treeDoc.createFolder(folderB);

      const folders = treeDoc.getActiveFolders();

      // Should be sorted by order
      expect(folders.map((f) => f.id)).toEqual(['a', 'b', 'c']);

      treeDoc.destroy();
    });

    it('should use name as secondary sort for same order values', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      // Create folders with same order (edge case)
      const folderB: FolderData = {
        id: 'b' as EntityId,
        name: 'Banana',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'Apple',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      treeDoc.createFolder(folderB);
      treeDoc.createFolder(folderA);

      const folders = treeDoc.getActiveFolders();

      // Same order, so should fall back to name
      expect(folders.map((f) => f.name)).toEqual(['Apple', 'Banana']);

      treeDoc.destroy();
    });
  });

  describe('getSiblings', () => {
    it('should return siblings including the folder itself', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'A',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const folderB: FolderData = {
        id: 'b' as EntityId,
        name: 'B',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      };
      const child: FolderData = {
        id: 'c' as EntityId,
        name: 'Child',
        parentId: 'a' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };

      treeDoc.createFolder(folderA);
      treeDoc.createFolder(folderB);
      treeDoc.createFolder(child);

      // Get siblings of A (root level)
      const rootSiblings = treeDoc.getSiblings('a' as EntityId);
      expect(rootSiblings.map((f) => f.id).sort()).toEqual(['a', 'b']);

      // Get siblings of child (under A)
      const childSiblings = treeDoc.getSiblings('c' as EntityId);
      expect(childSiblings.map((f) => f.id)).toEqual(['c']);

      treeDoc.destroy();
    });
  });

  describe('getDescendants', () => {
    it('should return all descendants in breadth-first order', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      // Create tree:
      // root
      //   ├─ child1
      //   │   └─ grandchild1
      //   └─ child2

      const root: FolderData = {
        id: 'root' as EntityId,
        name: 'Root',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const child1: FolderData = {
        id: 'child1' as EntityId,
        name: 'Child1',
        parentId: 'root' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };
      const child2: FolderData = {
        id: 'child2' as EntityId,
        name: 'Child2',
        parentId: 'root' as EntityId,
        sdId,
        order: 1,
        deleted: false,
      };
      const grandchild1: FolderData = {
        id: 'grandchild1' as EntityId,
        name: 'Grandchild1',
        parentId: 'child1' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };

      treeDoc.createFolder(root);
      treeDoc.createFolder(child1);
      treeDoc.createFolder(child2);
      treeDoc.createFolder(grandchild1);

      const descendants = treeDoc.getDescendants('root' as EntityId);

      // Should get child1, child2 (breadth-first level 1), then grandchild1 (level 2)
      expect(descendants).toHaveLength(3);
      expect(descendants.map((f) => f.id)).toEqual(['child1', 'child2', 'grandchild1']);

      treeDoc.destroy();
    });

    it('should exclude deleted descendants', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const root: FolderData = {
        id: 'root' as EntityId,
        name: 'Root',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const child1: FolderData = {
        id: 'child1' as EntityId,
        name: 'Child1',
        parentId: 'root' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };
      const child2: FolderData = {
        id: 'child2' as EntityId,
        name: 'Child2',
        parentId: 'root' as EntityId,
        sdId,
        order: 1,
        deleted: false,
      };

      treeDoc.createFolder(root);
      treeDoc.createFolder(child1);
      treeDoc.createFolder(child2);
      treeDoc.deleteFolder('child2' as EntityId);

      const descendants = treeDoc.getDescendants('root' as EntityId);

      expect(descendants).toHaveLength(1);
      expect(descendants[0]?.id).toBe('child1');

      treeDoc.destroy();
    });

    it('should return empty array for folder with no children', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const folder: FolderData = {
        id: 'folder' as EntityId,
        name: 'Folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      treeDoc.createFolder(folder);

      const descendants = treeDoc.getDescendants('folder' as EntityId);

      expect(descendants).toEqual([]);

      treeDoc.destroy();
    });

    it('should not include the folder itself in descendants', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const folder: FolderData = {
        id: 'folder' as EntityId,
        name: 'Folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const child: FolderData = {
        id: 'child' as EntityId,
        name: 'Child',
        parentId: 'folder' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };

      treeDoc.createFolder(folder);
      treeDoc.createFolder(child);

      const descendants = treeDoc.getDescendants('folder' as EntityId);

      expect(descendants.some((f) => f.id === 'folder')).toBe(false);

      treeDoc.destroy();
    });
  });

  describe('hasDeletedAncestor', () => {
    it('should return false when folder has no ancestors', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const root: FolderData = {
        id: 'root' as EntityId,
        name: 'Root',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      treeDoc.createFolder(root);

      expect(treeDoc.hasDeletedAncestor('root' as EntityId)).toBe(false);

      treeDoc.destroy();
    });

    it('should return false when all ancestors are active', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const root: FolderData = {
        id: 'root' as EntityId,
        name: 'Root',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const child: FolderData = {
        id: 'child' as EntityId,
        name: 'Child',
        parentId: 'root' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };

      treeDoc.createFolder(root);
      treeDoc.createFolder(child);

      expect(treeDoc.hasDeletedAncestor('child' as EntityId)).toBe(false);

      treeDoc.destroy();
    });

    it('should return true when parent is deleted', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const root: FolderData = {
        id: 'root' as EntityId,
        name: 'Root',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const child: FolderData = {
        id: 'child' as EntityId,
        name: 'Child',
        parentId: 'root' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };

      treeDoc.createFolder(root);
      treeDoc.createFolder(child);
      treeDoc.deleteFolder('root' as EntityId);

      expect(treeDoc.hasDeletedAncestor('child' as EntityId)).toBe(true);

      treeDoc.destroy();
    });

    it('should return true when grandparent is deleted', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const root: FolderData = {
        id: 'root' as EntityId,
        name: 'Root',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const child: FolderData = {
        id: 'child' as EntityId,
        name: 'Child',
        parentId: 'root' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };
      const grandchild: FolderData = {
        id: 'grandchild' as EntityId,
        name: 'Grandchild',
        parentId: 'child' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };

      treeDoc.createFolder(root);
      treeDoc.createFolder(child);
      treeDoc.createFolder(grandchild);
      treeDoc.deleteFolder('root' as EntityId);

      expect(treeDoc.hasDeletedAncestor('grandchild' as EntityId)).toBe(true);

      treeDoc.destroy();
    });

    it('should return false when parent does not exist (orphaned — treat as root-level)', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const orphan: FolderData = {
        id: 'orphan' as EntityId,
        name: 'Orphan',
        parentId: 'non-existent' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };

      treeDoc.createFolder(orphan);

      // Parent doesn't exist in CRDT (e.g. orphaned by an early bug) — treat as
      // root-level rather than hiding it.
      expect(treeDoc.hasDeletedAncestor('orphan' as EntityId)).toBe(false);

      treeDoc.destroy();
    });

    it('should return true for non-existent folder', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      expect(treeDoc.hasDeletedAncestor('non-existent' as EntityId)).toBe(true);

      treeDoc.destroy();
    });

    it('should terminate and return true when parent chain has a cycle', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      // Construct a folderMap with a cycle: A→B→A
      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'A',
        parentId: 'b' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };
      const folderB: FolderData = {
        id: 'b' as EntityId,
        name: 'B',
        parentId: 'a' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };
      const folderMap = new Map<EntityId, FolderData>([
        ['a' as EntityId, folderA],
        ['b' as EntityId, folderB],
      ]);

      // Should terminate (not infinite loop) and return true (cycle = invalid ancestry)
      expect(treeDoc.hasDeletedAncestor('a' as EntityId, folderMap)).toBe(true);

      treeDoc.destroy();
    });
  });

  describe('getVisibleFolders', () => {
    it('should return only non-deleted folders without deleted ancestors', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const root1: FolderData = {
        id: 'root1' as EntityId,
        name: 'Root1',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const root2: FolderData = {
        id: 'root2' as EntityId,
        name: 'Root2',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      };
      const child1: FolderData = {
        id: 'child1' as EntityId,
        name: 'Child1',
        parentId: 'root1' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };
      const child2: FolderData = {
        id: 'child2' as EntityId,
        name: 'Child2',
        parentId: 'root2' as EntityId,
        sdId,
        order: 0,
        deleted: false,
      };

      treeDoc.createFolder(root1);
      treeDoc.createFolder(root2);
      treeDoc.createFolder(child1);
      treeDoc.createFolder(child2);

      // Delete root2 - this should hide both root2 and child2
      treeDoc.deleteFolder('root2' as EntityId);

      const visible = treeDoc.getVisibleFolders();

      expect(visible).toHaveLength(2);
      expect(visible.map((f) => f.id).sort()).toEqual(['child1', 'root1']);

      treeDoc.destroy();
    });

    it('should include folders whose parent does not exist in CRDT (orphaned by early bug)', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const real: FolderData = {
        id: 'real' as EntityId,
        name: 'Real',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      // Simulates folders whose parent was never created in the CRDT (early bug scenario).
      // These should appear as root-level visible folders rather than being hidden.
      const orphan1: FolderData = {
        id: 'orphan1' as EntityId,
        name: 'Orphan1',
        parentId: 'ghost-parent' as EntityId,
        sdId,
        order: 1,
        deleted: false,
      };
      const orphan2: FolderData = {
        id: 'orphan2' as EntityId,
        name: 'Orphan2',
        parentId: 'ghost-parent' as EntityId,
        sdId,
        order: 2,
        deleted: false,
      };

      treeDoc.createFolder(real);
      treeDoc.createFolder(orphan1);
      treeDoc.createFolder(orphan2);

      const visible = treeDoc.getVisibleFolders();

      expect(visible).toHaveLength(3);
      expect(visible.map((f) => f.id).sort()).toEqual(['orphan1', 'orphan2', 'real']);

      treeDoc.destroy();
    });

    it('should exclude directly deleted folders', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const folder1: FolderData = {
        id: 'folder1' as EntityId,
        name: 'Folder1',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const folder2: FolderData = {
        id: 'folder2' as EntityId,
        name: 'Folder2',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      };

      treeDoc.createFolder(folder1);
      treeDoc.createFolder(folder2);
      treeDoc.deleteFolder('folder2' as EntityId);

      const visible = treeDoc.getVisibleFolders();

      expect(visible).toHaveLength(1);
      expect(visible[0]?.id).toBe('folder1');

      treeDoc.destroy();
    });

    it('should sort folders by order then by name', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      const folderC: FolderData = {
        id: 'c' as EntityId,
        name: 'Charlie',
        parentId: null,
        sdId,
        order: 2,
        deleted: false,
      };
      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'Alice',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const folderB: FolderData = {
        id: 'b' as EntityId,
        name: 'Bob',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      };

      treeDoc.createFolder(folderC);
      treeDoc.createFolder(folderA);
      treeDoc.createFolder(folderB);

      const visible = treeDoc.getVisibleFolders();

      expect(visible.map((f) => f.id)).toEqual(['a', 'b', 'c']);

      treeDoc.destroy();
    });

    it('should use case-insensitive name sorting as secondary sort', () => {
      const treeDoc = new FolderTreeDoc(sdId);

      // Same order, different names
      const folderZ: FolderData = {
        id: 'z' as EntityId,
        name: 'Zebra',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const folderA: FolderData = {
        id: 'a' as EntityId,
        name: 'apple',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      treeDoc.createFolder(folderZ);
      treeDoc.createFolder(folderA);

      const visible = treeDoc.getVisibleFolders();

      // Should sort by name (case-insensitive) when order is same
      expect(visible.map((f) => f.name)).toEqual(['apple', 'Zebra']);

      treeDoc.destroy();
    });
  });
});
