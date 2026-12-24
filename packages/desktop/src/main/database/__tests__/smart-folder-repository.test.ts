/**
 * Smart Folder Repository Tests
 *
 * Tests for SQLite cache operations for smart folders.
 */

import { SmartFolderRepository, type SmartFolderCache } from '../smart-folder-repository';
import type { DatabaseAdapter } from '@notecove/shared';
import { createMockDatabaseAdapter } from '../../__tests__/test-utils';

function createFilterJson(): string {
  return JSON.stringify({
    version: 1,
    itemTypes: ['note', 'task'],
    folderIds: null,
    includeSubfolders: false,
    tagFilter: null,
    textSearch: null,
    createdAfter: null,
    createdBefore: null,
    modifiedAfter: null,
    modifiedBefore: null,
    combineMode: 'and',
  });
}

function createSortJson(): string {
  return JSON.stringify({ field: 'modified', direction: 'desc' });
}

function createMockAdapter() {
  return createMockDatabaseAdapter();
}

function makeSf(overrides: Partial<SmartFolderCache> = {}): SmartFolderCache {
  return {
    id: 'sf-1',
    sdId: 'sd-1',
    name: 'My Smart Folder',
    icon: 'star',
    filterJson: createFilterJson(),
    sortJson: createSortJson(),
    created: 1000,
    modified: 2000,
    deleted: false,
    order: 0,
    ...overrides,
  };
}

describe('SmartFolderRepository', () => {
  let repo: SmartFolderRepository;
  let adapter: jest.Mocked<DatabaseAdapter>;

  beforeEach(() => {
    adapter = createMockAdapter();
    repo = new SmartFolderRepository(adapter);
  });

  describe('upsertSmartFolder', () => {
    it('should execute INSERT OR REPLACE with correct params', async () => {
      const sf = makeSf();
      await repo.upsertSmartFolder(sf);
      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('INSERT OR REPLACE INTO smart_folders'),
        ['sf-1', 'sd-1', 'My Smart Folder', 'star', sf.filterJson, sf.sortJson, 1000, 2000, 0, 0]
      );
    });

    it('should set deleted=1 for deleted folders', async () => {
      const sf = makeSf({ deleted: true });
      await repo.upsertSmartFolder(sf);
      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('INSERT OR REPLACE INTO smart_folders'),
        expect.arrayContaining([1])
      );
    });
  });

  describe('getSmartFolder', () => {
    it('should query by id', async () => {
      adapter.get.mockResolvedValueOnce({
        id: 'sf-1',
        sd_id: 'sd-1',
        name: 'Test',
        icon: 'star',
        filter_json: '{}',
        sort_json: '{}',
        created: 1000,
        modified: 2000,
        deleted: 0,
        sort_order: 0,
      });
      const result = await repo.getSmartFolder('sf-1');
      expect(adapter.get).toHaveBeenCalledWith(expect.stringContaining('FROM smart_folders'), [
        'sf-1',
      ]);
      expect(result).not.toBeNull();
      expect(result!.id).toBe('sf-1');
      expect(result!.name).toBe('Test');
      expect(result!.sdId).toBe('sd-1');
    });

    it('should return null for non-existent folder', async () => {
      const result = await repo.getSmartFolder('nonexistent');
      expect(result).toBeNull();
    });
  });

  describe('getSmartFoldersBySd', () => {
    it('should query by sd_id', async () => {
      adapter.all.mockResolvedValueOnce([
        {
          id: 'sf-1',
          sd_id: 'sd-1',
          name: 'First',
          icon: 'star',
          filter_json: '{}',
          sort_json: '{}',
          created: 1000,
          modified: 2000,
          deleted: 0,
          sort_order: 0,
        },
      ]);
      const result = await repo.getSmartFoldersBySd('sd-1');
      expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining('WHERE sd_id = ?'), [
        'sd-1',
      ]);
      expect(result).toHaveLength(1);
      expect(result[0]!.sdId).toBe('sd-1');
    });
  });

  describe('deleteSmartFolder', () => {
    it('should delete by id', async () => {
      await repo.deleteSmartFolder('sf-1');
      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM smart_folders'),
        ['sf-1']
      );
    });
  });

  describe('upsertItemPosition', () => {
    it('should execute INSERT OR REPLACE with correct params', async () => {
      await repo.upsertItemPosition('sf-1', 'item-1', 'note', 'a0');
      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('INSERT OR REPLACE INTO smart_folder_item_positions'),
        ['sf-1', 'item-1', 'note', 'a0']
      );
    });
  });

  describe('deleteItemPosition', () => {
    it('should delete a specific position', async () => {
      await repo.deleteItemPosition('sf-1', 'item-1');
      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM smart_folder_item_positions'),
        ['sf-1', 'item-1']
      );
    });
  });

  describe('deleteAllItemPositions', () => {
    it('should delete all positions for a smart folder', async () => {
      await repo.deleteAllItemPositions('sf-1');
      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM smart_folder_item_positions'),
        ['sf-1']
      );
    });
  });

  describe('getItemPositions', () => {
    it('should return positions for a smart folder', async () => {
      adapter.all.mockResolvedValueOnce([
        { smart_folder_id: 'sf-1', item_id: 'item-1', item_type: 'note', position: 'a0' },
        { smart_folder_id: 'sf-1', item_id: 'item-2', item_type: 'task', position: 'b0' },
      ]);
      const result = await repo.getItemPositions('sf-1');
      expect(result).toHaveLength(2);
      expect(result[0]!.itemId).toBe('item-1');
      expect(result[1]!.itemId).toBe('item-2');
    });
  });

  describe('executeQuery', () => {
    it('should execute SQL and return rows', async () => {
      const mockRows = [
        { id: 'note-1', item_type: 'note', title: 'Test Note' },
        { id: 'task-1', item_type: 'task', title: 'Test Task' },
      ];
      adapter.all.mockResolvedValueOnce(mockRows);
      const result = await repo.executeQuery('SELECT * FROM notes WHERE deleted = ?', [0]);
      expect(adapter.all).toHaveBeenCalledWith('SELECT * FROM notes WHERE deleted = ?', [0]);
      expect(result).toEqual(mockRows);
    });

    it('should return empty array for no results', async () => {
      const result = await repo.executeQuery('SELECT * FROM notes WHERE 1=0', []);
      expect(result).toEqual([]);
    });
  });

  describe('getQueryCount', () => {
    it('should wrap query in COUNT and return count', async () => {
      adapter.get.mockResolvedValueOnce({ count: 42 });
      const result = await repo.getQueryCount('SELECT * FROM notes WHERE deleted = ?', [0]);
      expect(adapter.get).toHaveBeenCalledWith(
        'SELECT COUNT(*) as count FROM (SELECT * FROM notes WHERE deleted = ?)',
        [0]
      );
      expect(result).toBe(42);
    });

    it('should return 0 when no results', async () => {
      adapter.get.mockResolvedValueOnce(null);
      const result = await repo.getQueryCount('SELECT * FROM notes WHERE 1=0', []);
      expect(result).toBe(0);
    });
  });

  describe('isItemInResults', () => {
    it('returns true when item is in query results', async () => {
      adapter.get.mockResolvedValueOnce({ 1: 1 });
      const result = await repo.isItemInResults('SELECT id FROM tasks', [], 'task-1');
      expect(adapter.get).toHaveBeenCalledWith(
        'SELECT 1 FROM (SELECT id FROM tasks) WHERE id = ? LIMIT 1',
        ['task-1']
      );
      expect(result).toBe(true);
    });

    it('returns false when item is not in query results', async () => {
      adapter.get.mockResolvedValueOnce(null);
      const result = await repo.isItemInResults('SELECT id FROM tasks', [], 'task-99');
      expect(result).toBe(false);
    });

    it('appends itemId to existing params', async () => {
      adapter.get.mockResolvedValueOnce({ 1: 1 });
      await repo.isItemInResults('SELECT id FROM tasks WHERE sd_id = ?', ['sd-1'], 'task-1');
      expect(adapter.get).toHaveBeenCalledWith(expect.stringContaining('WHERE id = ? LIMIT 1'), [
        'sd-1',
        'task-1',
      ]);
    });
  });

  describe('syncFromCRDT', () => {
    it('should upsert from CRDT smart folder data', async () => {
      const smartFolder = {
        id: 'sf-1',
        name: 'From CRDT',
        icon: 'star',
        filter: JSON.parse(createFilterJson()) as Record<string, unknown>,
        sort: JSON.parse(createSortJson()) as Record<string, unknown>,
        sdId: 'sd-1',
        created: 1000,
        modified: 2000,
        deleted: false,
        order: 0,
      };
      await repo.syncFromCRDT(smartFolder);
      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('INSERT OR REPLACE INTO smart_folders'),
        expect.arrayContaining(['sf-1', 'sd-1', 'From CRDT'])
      );
    });
  });
});
