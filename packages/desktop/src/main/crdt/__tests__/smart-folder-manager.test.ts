/**
 * Smart Folder Manager Tests
 *
 * Tests for SmartFolderManager covering:
 * - Load smart folder doc (initial + cached)
 * - Reload from disk (cross-instance sync)
 * - Update handling with activity logging
 * - SQLite cache sync
 * - Destroy/cleanup
 */

import * as Y from 'yjs';
import type { AppendLogManager, ActivityLogger } from '@shared/storage';
import type { SqliteDatabase } from '../../database/database';
import type { SmartFolderRepository } from '../../database/smart-folder-repository';

// Mock SmartFolderDoc to control behavior
const mockSmartFolderDocInstances: Array<{
  sdId: string;
  doc: Y.Doc;
  getAllFolders: jest.Mock;
  getFolder: jest.Mock;
  getItemPositions: jest.Mock;
  destroy: jest.Mock;
  hasEntryCountViolation: jest.Mock;
  getEntryCount: jest.Mock;
  getEntryCountHighWaterMark: jest.Mock;
}> = [];

jest.mock('@notecove/shared', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@notecove/shared');
  return {
    ...actual,
    SmartFolderDoc: jest.fn().mockImplementation((sdId: string, existingDoc?: unknown) => {
      const doc = (existingDoc as Y.Doc) ?? new Y.Doc();
      const instance = {
        sdId,
        doc,
        getAllFolders: jest.fn().mockReturnValue([]),
        getFolder: jest.fn().mockReturnValue(null),
        getItemPositions: jest.fn().mockReturnValue({}),
        destroy: jest.fn(),
        hasEntryCountViolation: jest.fn().mockReturnValue(false),
        getEntryCount: jest.fn().mockReturnValue(0),
        getEntryCountHighWaterMark: jest.fn().mockReturnValue(0),
      };
      mockSmartFolderDocInstances.push(instance);
      return instance;
    }),
  };
});

// Import after mocks
import { SmartFolderManager } from '../smart-folder-manager';

function createMockStorageManager(): jest.Mocked<
  Pick<AppendLogManager, 'loadSmartFolders' | 'writeSmartFolderUpdate' | 'saveSmartFolderSnapshot'>
> {
  return {
    loadSmartFolders: jest.fn().mockImplementation(async () => {
      return { doc: new Y.Doc(), vectorClock: {} };
    }),
    writeSmartFolderUpdate: jest.fn().mockResolvedValue(1),
    saveSmartFolderSnapshot: jest.fn().mockResolvedValue(undefined),
  };
}

function createMockActivityLogger(): jest.Mocked<Pick<ActivityLogger, 'recordActivity'>> {
  return {
    recordActivity: jest.fn().mockResolvedValue(undefined),
  };
}

function createMockSmartFolderRepo(): jest.Mocked<Pick<SmartFolderRepository, 'syncFromCRDT'>> {
  return {
    syncFromCRDT: jest.fn().mockResolvedValue(undefined),
  };
}

function createMockDatabase(repo: ReturnType<typeof createMockSmartFolderRepo>) {
  return {
    getSmartFolderRepository: jest.fn().mockReturnValue(repo),
  } as unknown as SqliteDatabase;
}

describe('SmartFolderManager', () => {
  let storageManager: ReturnType<typeof createMockStorageManager>;
  let activityLogger: ReturnType<typeof createMockActivityLogger>;
  let smartFolderRepo: ReturnType<typeof createMockSmartFolderRepo>;
  let database: SqliteDatabase;
  let manager: SmartFolderManager;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSmartFolderDocInstances.length = 0;

    storageManager = createMockStorageManager();
    activityLogger = createMockActivityLogger();
    smartFolderRepo = createMockSmartFolderRepo();
    database = createMockDatabase(smartFolderRepo);

    manager = new SmartFolderManager(
      storageManager as unknown as AppendLogManager,
      database,
      () => activityLogger as unknown as ActivityLogger | undefined
    );
  });

  afterEach(() => {
    manager.destroy();
  });

  describe('loadSmartFolderDoc', () => {
    it('should create and load a SmartFolderDoc for a new SD', async () => {
      const result = await manager.loadSmartFolderDoc('sd-1');

      expect(result).toBeDefined();
      expect(storageManager.loadSmartFolders).toHaveBeenCalledWith('sd-1');
      expect(mockSmartFolderDocInstances).toHaveLength(1);
      expect(mockSmartFolderDocInstances[0]!.sdId).toBe('sd-1');
    });

    it('should return cached doc on second call', async () => {
      const first = await manager.loadSmartFolderDoc('sd-1');
      const second = await manager.loadSmartFolderDoc('sd-1');

      expect(first).toBe(second);
      expect(storageManager.loadSmartFolders).toHaveBeenCalledTimes(1);
    });

    it('should load separate docs for different SDs', async () => {
      const doc1 = await manager.loadSmartFolderDoc('sd-1');
      const doc2 = await manager.loadSmartFolderDoc('sd-2');

      expect(doc1).not.toBe(doc2);
      expect(storageManager.loadSmartFolders).toHaveBeenCalledTimes(2);
    });

    it('should sync to SQLite cache after loading', async () => {
      const mockFolder = {
        id: 'sf-1',
        name: 'Test',
        icon: 'star' as const,
        filter: {
          version: 1 as const,
          itemTypes: ['note' as const],
          folderIds: null,
          includeSubfolders: false,
          tagFilter: null,
          textSearch: null,
          createdAfter: null,
          createdBefore: null,
          modifiedAfter: null,
          modifiedBefore: null,
          combineMode: 'and' as const,
        },
        sort: { field: 'modified' as const, direction: 'desc' as const },
        sdId: 'sd-1',
        created: 1000,
        modified: 2000,
        deleted: false,
      };

      // The SmartFolderDoc mock will return folders after loading
      // We need to set this up before loading
      const { SmartFolderDoc } = jest.requireMock<{ SmartFolderDoc: jest.Mock }>(
        '@notecove/shared'
      );
      SmartFolderDoc.mockImplementationOnce((sdId: string, existingDoc?: unknown) => {
        const doc = (existingDoc as Y.Doc) ?? new Y.Doc();
        const instance = {
          sdId,
          doc,
          getAllFolders: jest.fn().mockReturnValue([mockFolder]),
          getFolder: jest.fn().mockReturnValue(null),
          getItemPositions: jest.fn().mockReturnValue({}),
          destroy: jest.fn(),
          hasEntryCountViolation: jest.fn().mockReturnValue(false),
          getEntryCount: jest.fn().mockReturnValue(0),
          getEntryCountHighWaterMark: jest.fn().mockReturnValue(0),
        };
        mockSmartFolderDocInstances.push(instance);
        return instance;
      });

      await manager.loadSmartFolderDoc('sd-1');

      expect(smartFolderRepo.syncFromCRDT).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'sf-1', name: 'Test', sdId: expect.any(String) })
      );
    });
  });

  describe('reloadSmartFolderDoc', () => {
    it('should reload from disk and merge state', async () => {
      await manager.loadSmartFolderDoc('sd-1');
      storageManager.loadSmartFolders.mockClear();

      await manager.reloadSmartFolderDoc('sd-1');

      expect(storageManager.loadSmartFolders).toHaveBeenCalledWith('sd-1');
    });

    it('should load first if not already loaded', async () => {
      await manager.reloadSmartFolderDoc('sd-1');

      // Should have loaded (which calls loadSmartFolders) then reloaded
      expect(storageManager.loadSmartFolders).toHaveBeenCalledWith('sd-1');
    });

    it('should deduplicate concurrent reloads', async () => {
      await manager.loadSmartFolderDoc('sd-1');
      storageManager.loadSmartFolders.mockClear();

      // Fire two reloads concurrently
      const reload1 = manager.reloadSmartFolderDoc('sd-1');
      const reload2 = manager.reloadSmartFolderDoc('sd-1');

      await Promise.all([reload1, reload2]);

      // Only one reload should have actually executed
      expect(storageManager.loadSmartFolders).toHaveBeenCalledTimes(1);
    });
  });

  describe('update handling', () => {
    it('should write updates to disk and record activity', async () => {
      const sfDoc = await manager.loadSmartFolderDoc('sd-1');

      // Trigger an update on the Y.Doc (simulate a CRDT mutation)
      const doc = sfDoc.doc;

      // Simulate a non-load update by directly triggering on the doc
      // The manager registers a listener on doc 'update' events
      doc.transact(() => {
        doc.getMap('test').set('key', 'value');
      });

      // Allow async handler to complete
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(storageManager.writeSmartFolderUpdate).toHaveBeenCalledWith(
        'sd-1',
        expect.any(Uint8Array)
      );
      expect(activityLogger.recordActivity).toHaveBeenCalledWith(
        'virtual-folder',
        '0',
        expect.any(Number)
      );
    });

    it('should NOT write updates with load origin to disk', async () => {
      const sfDoc = await manager.loadSmartFolderDoc('sd-1');

      // Clear mocks from the initial load
      storageManager.writeSmartFolderUpdate.mockClear();
      activityLogger.recordActivity.mockClear();

      // Simulate a load-origin update (should be skipped)
      Y.applyUpdate(sfDoc.doc, Y.encodeStateAsUpdate(new Y.Doc()), 'load');

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(storageManager.writeSmartFolderUpdate).not.toHaveBeenCalled();
      expect(activityLogger.recordActivity).not.toHaveBeenCalled();
    });

    it('should NOT write updates with reload origin to disk', async () => {
      const sfDoc = await manager.loadSmartFolderDoc('sd-1');

      storageManager.writeSmartFolderUpdate.mockClear();
      activityLogger.recordActivity.mockClear();

      Y.applyUpdate(sfDoc.doc, Y.encodeStateAsUpdate(new Y.Doc()), 'reload');

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(storageManager.writeSmartFolderUpdate).not.toHaveBeenCalled();
    });
  });

  describe('getSmartFolderDoc', () => {
    it('should return undefined if not loaded', () => {
      expect(manager.getSmartFolderDoc('sd-1')).toBeUndefined();
    });

    it('should return the loaded doc', async () => {
      const loaded = await manager.loadSmartFolderDoc('sd-1');
      expect(manager.getSmartFolderDoc('sd-1')).toBe(loaded);
    });
  });

  describe('syncSmartFoldersToCache', () => {
    it('should be callable externally for force sync', async () => {
      const mockFolder = {
        id: 'sf-1',
        name: 'Synced',
        icon: 'star' as const,
        filter: {
          version: 1 as const,
          itemTypes: ['note' as const],
          folderIds: null,
          includeSubfolders: false,
          tagFilter: null,
          textSearch: null,
          createdAfter: null,
          createdBefore: null,
          modifiedAfter: null,
          modifiedBefore: null,
          combineMode: 'and' as const,
        },
        sort: { field: 'modified' as const, direction: 'desc' as const },
        sdId: 'sd-1',
        created: 1000,
        modified: 2000,
        deleted: false,
      };

      const { SmartFolderDoc } = jest.requireMock<{ SmartFolderDoc: jest.Mock }>(
        '@notecove/shared'
      );
      SmartFolderDoc.mockImplementationOnce((sdId: string, existingDoc?: unknown) => {
        const doc = (existingDoc as Y.Doc) ?? new Y.Doc();
        const instance = {
          sdId,
          doc,
          getAllFolders: jest.fn().mockReturnValue([mockFolder]),
          getFolder: jest.fn().mockReturnValue(null),
          getItemPositions: jest.fn().mockReturnValue({}),
          destroy: jest.fn(),
          hasEntryCountViolation: jest.fn().mockReturnValue(false),
          getEntryCount: jest.fn().mockReturnValue(0),
          getEntryCountHighWaterMark: jest.fn().mockReturnValue(0),
        };
        mockSmartFolderDocInstances.push(instance);
        return instance;
      });

      await manager.loadSmartFolderDoc('sd-1');
      smartFolderRepo.syncFromCRDT.mockClear();

      await manager.syncSmartFoldersToCache('sd-1');

      expect(smartFolderRepo.syncFromCRDT).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'sf-1', sdId: expect.any(String) })
      );
    });
  });

  describe('flushPendingWrite', () => {
    it('waits for the disk write triggered by the most recent doc update', async () => {
      let resolveWrite!: (seq: number) => void;
      storageManager.writeSmartFolderUpdate.mockImplementation(
        () =>
          new Promise<number>((resolve) => {
            resolveWrite = resolve;
          })
      );

      const sfDoc = await manager.loadSmartFolderDoc('sd-1');
      const doc = sfDoc.doc;

      doc.transact(() => {
        doc.getMap('test').set('key', 'value');
      });

      let flushed = false;
      const flushPromise = manager.flushPendingWrite('sd-1').then(() => {
        flushed = true;
      });

      // The write hasn't resolved yet, so the flush must still be pending.
      await Promise.resolve();
      await Promise.resolve();
      expect(flushed).toBe(false);

      resolveWrite(1);
      await flushPromise;

      expect(flushed).toBe(true);
    });

    it('resolves immediately when there is no pending write', async () => {
      await manager.loadSmartFolderDoc('sd-1');
      await expect(manager.flushPendingWrite('sd-1')).resolves.toBeUndefined();
    });
  });

  describe('syncSmartFoldersToCache durability', () => {
    it('waits for the pending disk write before syncing to cache', async () => {
      let resolveWrite!: (seq: number) => void;
      storageManager.writeSmartFolderUpdate.mockImplementation(
        () =>
          new Promise<number>((resolve) => {
            resolveWrite = resolve;
          })
      );

      const sfDoc = await manager.loadSmartFolderDoc('sd-1');
      const doc = sfDoc.doc;

      doc.transact(() => {
        doc.getMap('test').set('key', 'value');
      });

      let synced = false;
      const syncPromise = manager.syncSmartFoldersToCache('sd-1').then(() => {
        synced = true;
      });

      await Promise.resolve();
      await Promise.resolve();
      expect(synced).toBe(false);

      resolveWrite(1);
      await syncPromise;

      expect(synced).toBe(true);
    });
  });

  describe('removeSmartFolderDoc', () => {
    it('should remove a specific SD doc and prevent sync writes', async () => {
      await manager.loadSmartFolderDoc('sd-1');
      await manager.loadSmartFolderDoc('sd-2');

      manager.removeSmartFolderDoc('sd-1');

      expect(manager.getSmartFolderDoc('sd-1')).toBeUndefined();
      expect(manager.getSmartFolderDoc('sd-2')).toBeDefined();
      expect(mockSmartFolderDocInstances[0]!.destroy).toHaveBeenCalled();
    });

    it('should be a no-op for non-existent SD', () => {
      expect(() => manager.removeSmartFolderDoc('sd-nonexistent')).not.toThrow();
    });

    it('should prevent syncToCache from writing after removal', async () => {
      await manager.loadSmartFolderDoc('sd-1');
      smartFolderRepo.syncFromCRDT.mockClear();

      manager.removeSmartFolderDoc('sd-1');
      await manager.syncSmartFoldersToCache('sd-1');

      expect(smartFolderRepo.syncFromCRDT).not.toHaveBeenCalled();
    });
  });

  describe('destroy', () => {
    it('should destroy all loaded docs', async () => {
      await manager.loadSmartFolderDoc('sd-1');
      await manager.loadSmartFolderDoc('sd-2');

      manager.destroy();

      expect(manager.getSmartFolderDoc('sd-1')).toBeUndefined();
      expect(manager.getSmartFolderDoc('sd-2')).toBeUndefined();
    });
  });
});
