/**
 * Tests for SmartFolderDoc - singleton CRDT document containing all smart folders for an SD
 */

import { SmartFolderDoc } from '../smart-folder-doc.js';
import { DEFAULT_FILTER_CONFIG, DEFAULT_SORT_CONFIG } from '../../types/smart-folder-types.js';
import type {
  FilterConfig,
  SortConfig,
  CreateSmartFolderInput,
} from '../../types/smart-folder-types.js';
import * as Y from 'yjs';

describe('SmartFolderDoc', () => {
  const testSdId = 'test-sd-id-00000000000000';

  const makeInput = (overrides?: Partial<CreateSmartFolderInput>): CreateSmartFolderInput => ({
    name: 'Test Smart Folder',
    icon: 'star',
    sdId: testSdId,
    ...overrides,
  });

  describe('constructor and static methods', () => {
    it('should create empty smart folder doc', () => {
      const doc = new SmartFolderDoc(testSdId);
      expect(doc.doc).toBeInstanceOf(Y.Doc);
      expect(doc.smartFolders).toBeInstanceOf(Y.Map);
      expect(doc.hasFolders()).toBe(false);
    });

    it('should create doc with existing Y.Doc', () => {
      const existingDoc = new Y.Doc();
      const doc = new SmartFolderDoc(testSdId, existingDoc);
      expect(doc.doc).toBe(existingDoc);
    });

    it('should create via static create method', () => {
      const doc = SmartFolderDoc.create(testSdId);
      expect(doc.doc).toBeInstanceOf(Y.Doc);
      expect(doc.hasFolders()).toBe(false);
    });

    it('should create from update', () => {
      const doc1 = new SmartFolderDoc(testSdId);
      doc1.createFolder(makeInput());

      const update = Y.encodeStateAsUpdate(doc1.doc);

      const doc2 = SmartFolderDoc.fromUpdate(testSdId, update);
      expect(doc2.hasFolders()).toBe(true);
      expect(doc2.getAllFolders()).toHaveLength(1);
    });

    it('should apply update', () => {
      const doc1 = new SmartFolderDoc(testSdId);
      doc1.createFolder(makeInput());

      const update = Y.encodeStateAsUpdate(doc1.doc);

      const doc2 = new SmartFolderDoc(testSdId);
      doc2.applyUpdate(update);

      expect(doc2.hasFolders()).toBe(true);
      expect(doc2.getAllFolders()).toHaveLength(1);
    });
  });

  describe('hasFolders', () => {
    it('should return false for empty doc', () => {
      const doc = new SmartFolderDoc(testSdId);
      expect(doc.hasFolders()).toBe(false);
    });

    it('should return true when folders exist', () => {
      const doc = new SmartFolderDoc(testSdId);
      doc.createFolder(makeInput());
      expect(doc.hasFolders()).toBe(true);
    });
  });

  describe('createFolder', () => {
    it('should create a smart folder with defaults', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());

      expect(folder.name).toBe('Test Smart Folder');
      expect(folder.icon).toBe('star');
      expect(folder.sdId).toBe(testSdId);
      expect(folder.deleted).toBe(false);
      expect(typeof folder.id).toBe('string');
      expect(folder.id.length).toBeGreaterThan(0);
      expect(folder.filter).toEqual(DEFAULT_FILTER_CONFIG);
      expect(folder.sort).toEqual(DEFAULT_SORT_CONFIG);
      expect(folder.created).toBeGreaterThan(0);
      expect(folder.modified).toBeGreaterThan(0);
    });

    it('should create a smart folder with custom filter and sort', () => {
      const doc = new SmartFolderDoc(testSdId);
      const customFilter: FilterConfig = {
        ...DEFAULT_FILTER_CONFIG,
        itemTypes: ['task'],
        textSearch: 'urgent',
      };
      const customSort: SortConfig = {
        field: 'priority',
        direction: 'desc',
      };

      const folder = doc.createFolder(
        makeInput({
          filter: customFilter,
          sort: customSort,
        })
      );

      expect(folder.filter.itemTypes).toEqual(['task']);
      expect(folder.filter.textSearch).toBe('urgent');
      expect(folder.sort.field).toBe('priority');
      expect(folder.sort.direction).toBe('desc');
    });

    it('should create multiple smart folders with unique IDs', () => {
      const doc = new SmartFolderDoc(testSdId);

      const folder1 = doc.createFolder(makeInput({ name: 'Folder 1' }));
      const folder2 = doc.createFolder(makeInput({ name: 'Folder 2' }));

      expect(folder1.id).not.toBe(folder2.id);
      expect(doc.getAllFolders()).toHaveLength(2);
    });
  });

  describe('updateFolder', () => {
    it('should update name', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());

      doc.updateFolder(folder.id, { name: 'New Name' });

      const updated = doc.getFolder(folder.id);
      expect(updated!.name).toBe('New Name');
    });

    it('should update icon', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());

      doc.updateFolder(folder.id, { icon: 'flag' });

      const updated = doc.getFolder(folder.id);
      expect(updated!.icon).toBe('flag');
    });

    it('should update filter', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());

      const newFilter: FilterConfig = {
        ...DEFAULT_FILTER_CONFIG,
        itemTypes: ['note'],
      };
      doc.updateFolder(folder.id, { filter: newFilter });

      const updated = doc.getFolder(folder.id);
      expect(updated!.filter.itemTypes).toEqual(['note']);
    });

    it('should update sort', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());

      const newSort: SortConfig = { field: 'title', direction: 'asc' };
      doc.updateFolder(folder.id, { sort: newSort });

      const updated = doc.getFolder(folder.id);
      expect(updated!.sort.field).toBe('title');
      expect(updated!.sort.direction).toBe('asc');
    });

    it('should update modified timestamp', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());
      const originalModified = folder.modified;

      // Small delay
      jest.useFakeTimers();
      jest.advanceTimersByTime(100);

      doc.updateFolder(folder.id, { name: 'Updated' });

      const updated = doc.getFolder(folder.id);
      expect(updated!.modified).toBeGreaterThanOrEqual(originalModified);

      jest.useRealTimers();
    });

    it('should throw error for non-existent folder', () => {
      const doc = new SmartFolderDoc(testSdId);
      expect(() => {
        doc.updateFolder('non-existent', { name: 'New' });
      }).toThrow('Smart folder not found');
    });
  });

  describe('deleteFolder', () => {
    it('should mark folder as deleted', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());

      doc.deleteFolder(folder.id);

      const deleted = doc.getFolder(folder.id);
      expect(deleted!.deleted).toBe(true);
    });

    it('should throw error for non-existent folder', () => {
      const doc = new SmartFolderDoc(testSdId);
      expect(() => {
        doc.deleteFolder('non-existent');
      }).toThrow('Smart folder not found');
    });
  });

  describe('getFolder', () => {
    it('should return null for non-existent folder', () => {
      const doc = new SmartFolderDoc(testSdId);
      expect(doc.getFolder('non-existent')).toBeNull();
    });

    it('should return folder by id', () => {
      const doc = new SmartFolderDoc(testSdId);
      const created = doc.createFolder(makeInput());

      const retrieved = doc.getFolder(created.id);
      expect(retrieved).not.toBeNull();
      expect(retrieved!.id).toBe(created.id);
      expect(retrieved!.name).toBe('Test Smart Folder');
    });
  });

  describe('getAllFolders', () => {
    it('should return empty array for no folders', () => {
      const doc = new SmartFolderDoc(testSdId);
      expect(doc.getAllFolders()).toEqual([]);
    });

    it('should return all folders', () => {
      const doc = new SmartFolderDoc(testSdId);

      doc.createFolder(makeInput({ name: 'Folder 1' }));
      doc.createFolder(makeInput({ name: 'Folder 2' }));
      doc.createFolder(makeInput({ name: 'Folder 3' }));

      const folders = doc.getAllFolders();
      expect(folders).toHaveLength(3);
      expect(folders.map((f) => f.name).sort()).toEqual(['Folder 1', 'Folder 2', 'Folder 3']);
    });

    it('should include deleted folders', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());

      doc.deleteFolder(folder.id);

      const folders = doc.getAllFolders();
      expect(folders).toHaveLength(1);
      expect(folders[0]!.deleted).toBe(true);
    });
  });

  describe('item positions', () => {
    it('should return empty positions for new folder', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());

      const positions = doc.getItemPositions(folder.id);
      expect(positions).toEqual({});
    });

    it('should set and get item position', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());

      doc.updateItemPosition(folder.id, 'item-1', 'a0');

      const positions = doc.getItemPositions(folder.id);
      expect(positions['item-1']).toBe('a0');
    });

    it('should update existing item position', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());

      doc.updateItemPosition(folder.id, 'item-1', 'a0');
      doc.updateItemPosition(folder.id, 'item-1', 'a1');

      const positions = doc.getItemPositions(folder.id);
      expect(positions['item-1']).toBe('a1');
    });

    it('should handle multiple items', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());

      doc.updateItemPosition(folder.id, 'item-1', 'a0');
      doc.updateItemPosition(folder.id, 'item-2', 'a1');
      doc.updateItemPosition(folder.id, 'item-3', 'a2');

      const positions = doc.getItemPositions(folder.id);
      expect(Object.keys(positions)).toHaveLength(3);
      expect(positions['item-1']).toBe('a0');
      expect(positions['item-2']).toBe('a1');
      expect(positions['item-3']).toBe('a2');
    });

    it('should remove item position', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());

      doc.updateItemPosition(folder.id, 'item-1', 'a0');
      doc.updateItemPosition(folder.id, 'item-2', 'a1');
      doc.removeItemPosition(folder.id, 'item-1');

      const positions = doc.getItemPositions(folder.id);
      expect(positions['item-1']).toBeUndefined();
      expect(positions['item-2']).toBe('a1');
    });

    it('should throw error for non-existent folder on updateItemPosition', () => {
      const doc = new SmartFolderDoc(testSdId);
      expect(() => {
        doc.updateItemPosition('non-existent', 'item-1', 'a0');
      }).toThrow('Smart folder not found');
    });

    it('should throw error for non-existent folder on getItemPositions', () => {
      const doc = new SmartFolderDoc(testSdId);
      expect(() => {
        doc.getItemPositions('non-existent');
      }).toThrow('Smart folder not found');
    });

    it('should throw error for non-existent folder on removeItemPosition', () => {
      const doc = new SmartFolderDoc(testSdId);
      expect(() => {
        doc.removeItemPosition('non-existent', 'item-1');
      }).toThrow('Smart folder not found');
    });
  });

  describe('CRDT synchronization', () => {
    it('should sync folders between two docs', () => {
      const doc1 = new SmartFolderDoc(testSdId);
      const doc2 = new SmartFolderDoc(testSdId);

      const folder = doc1.createFolder(makeInput({ name: 'Synced Folder' }));

      const update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      const synced = doc2.getFolder(folder.id);
      expect(synced).not.toBeNull();
      expect(synced!.name).toBe('Synced Folder');
    });

    it('should merge concurrent folder creations', () => {
      const doc1 = new SmartFolderDoc(testSdId);
      const doc2 = new SmartFolderDoc(testSdId);

      const folder1 = doc1.createFolder(makeInput({ name: 'Folder 1' }));
      const folder2 = doc2.createFolder(makeInput({ name: 'Folder 2' }));

      const update1 = Y.encodeStateAsUpdate(doc1.doc);
      const update2 = Y.encodeStateAsUpdate(doc2.doc);

      doc1.applyUpdate(update2);
      doc2.applyUpdate(update1);

      expect(doc1.getAllFolders()).toHaveLength(2);
      expect(doc2.getAllFolders()).toHaveLength(2);

      expect(doc1.getFolder(folder1.id)).not.toBeNull();
      expect(doc1.getFolder(folder2.id)).not.toBeNull();
      expect(doc2.getFolder(folder1.id)).not.toBeNull();
      expect(doc2.getFolder(folder2.id)).not.toBeNull();
    });

    it('should sync folder updates', () => {
      const doc1 = new SmartFolderDoc(testSdId);
      const doc2 = new SmartFolderDoc(testSdId);

      const folder = doc1.createFolder(makeInput({ name: 'Original' }));

      let update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      doc1.updateFolder(folder.id, { name: 'Updated' });

      update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      const synced = doc2.getFolder(folder.id);
      expect(synced!.name).toBe('Updated');
    });

    it('should sync deletion', () => {
      const doc1 = new SmartFolderDoc(testSdId);
      const doc2 = new SmartFolderDoc(testSdId);

      const folder = doc1.createFolder(makeInput());

      let update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      doc1.deleteFolder(folder.id);

      update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      const synced = doc2.getFolder(folder.id);
      expect(synced!.deleted).toBe(true);
    });

    it('should sync item positions', () => {
      const doc1 = new SmartFolderDoc(testSdId);
      const doc2 = new SmartFolderDoc(testSdId);

      const folder = doc1.createFolder(makeInput());

      let update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      doc1.updateItemPosition(folder.id, 'item-1', 'a0');
      doc1.updateItemPosition(folder.id, 'item-2', 'a1');

      update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      const positions = doc2.getItemPositions(folder.id);
      expect(positions['item-1']).toBe('a0');
      expect(positions['item-2']).toBe('a1');
    });

    it('should merge concurrent item position updates', () => {
      const doc1 = new SmartFolderDoc(testSdId);
      const doc2 = new SmartFolderDoc(testSdId);

      const folder = doc1.createFolder(makeInput());

      let update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      // Both add different items concurrently
      doc1.updateItemPosition(folder.id, 'item-1', 'a0');
      doc2.updateItemPosition(folder.id, 'item-2', 'a1');

      const update1 = Y.encodeStateAsUpdate(doc1.doc);
      const update2 = Y.encodeStateAsUpdate(doc2.doc);

      doc1.applyUpdate(update2);
      doc2.applyUpdate(update1);

      // Both should have both items
      const pos1 = doc1.getItemPositions(folder.id);
      const pos2 = doc2.getItemPositions(folder.id);

      expect(pos1['item-1']).toBe('a0');
      expect(pos1['item-2']).toBe('a1');
      expect(pos2['item-1']).toBe('a0');
      expect(pos2['item-2']).toBe('a1');
    });
  });

  describe('legacy filter migration', () => {
    it('should backfill missing date fields from legacy JSON that predates date filter support', () => {
      // Simulate a filter saved before createdAfter/createdBefore/modifiedAfter/modifiedBefore
      // were added to FilterConfig — those fields will be absent from the stored JSON.
      const legacyFilter = {
        version: 1,
        itemTypes: ['note', 'task'],
        folderIds: null,
        includeSubfolders: true,
        tagFilter: null,
        textSearch: null,
        combineMode: 'and',
        // intentionally omitting: createdAfter, createdBefore, modifiedAfter, modifiedBefore
      };

      const doc = new SmartFolderDoc(testSdId);
      // Create the folder normally first, then overwrite the filter with legacy JSON
      const folder = doc.createFolder(makeInput());
      const folderMap = doc.smartFolders.get(folder.id)!;
      folderMap.set('filter', JSON.stringify(legacyFilter));

      const retrieved = doc.getFolder(folder.id)!;
      expect(retrieved.filter.createdAfter).toBe(null);
      expect(retrieved.filter.createdBefore).toBe(null);
      expect(retrieved.filter.modifiedAfter).toBe(null);
      expect(retrieved.filter.modifiedBefore).toBe(null);
    });
  });

  describe('serialization', () => {
    it('should encode and decode state', () => {
      const doc1 = new SmartFolderDoc(testSdId);
      const folder = doc1.createFolder(makeInput({ name: 'Serialized' }));
      doc1.updateItemPosition(folder.id, 'item-1', 'a0');

      const encoded = doc1.encodeStateAsUpdate();

      const doc2 = new SmartFolderDoc(testSdId);
      doc2.applyUpdate(encoded);

      const retrieved = doc2.getFolder(folder.id);
      expect(retrieved!.name).toBe('Serialized');

      const positions = doc2.getItemPositions(folder.id);
      expect(positions['item-1']).toBe('a0');
    });

    it('should destroy document', () => {
      const doc = new SmartFolderDoc(testSdId);
      doc.createFolder(makeInput());

      doc.destroy();

      // After destroy, the Y.Doc should be destroyed
      expect(doc.doc.isDestroyed).toBe(true);
    });
  });

  describe('onChange', () => {
    it('should call listener on folder creation', () => {
      const doc = new SmartFolderDoc(testSdId);
      const listener = jest.fn();

      doc.onChange(listener);
      doc.createFolder(makeInput());

      expect(listener).toHaveBeenCalled();
    });

    it('should call listener on folder update', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());
      const listener = jest.fn();

      doc.onChange(listener);
      doc.updateFolder(folder.id, { name: 'Updated' });

      expect(listener).toHaveBeenCalled();
    });

    it('should call listener on item position update', () => {
      const doc = new SmartFolderDoc(testSdId);
      const folder = doc.createFolder(makeInput());
      const listener = jest.fn();

      doc.onChange(listener);
      doc.updateItemPosition(folder.id, 'item-1', 'a0');

      expect(listener).toHaveBeenCalled();
    });

    it('should return unsubscribe function', () => {
      const doc = new SmartFolderDoc(testSdId);
      const listener = jest.fn();

      const unsubscribe = doc.onChange(listener);
      unsubscribe();

      doc.createFolder(makeInput());

      expect(listener).not.toHaveBeenCalled();
    });
  });
});
