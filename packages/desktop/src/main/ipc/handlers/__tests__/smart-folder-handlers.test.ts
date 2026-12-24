/**
 * Smart Folder IPC Handler Tests
 *
 * Tests for smart folder operations: list, get, create, update, delete,
 * query, count, update-position, duplicate.
 *
 * Handlers now use the singleton SmartFolderDoc from CRDTManager.
 */

import type { HandlerContext } from '../types';
import type { SmartFolderCache } from '../../../database/smart-folder-repository';
import type { FilterConfig, SortConfig, SmartFolder } from '@notecove/shared';

// Mock electron
jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

// Create a mock SmartFolderDoc instance
const mockSmartFolderDocInstance = {
  createFolder: jest.fn(),
  updateFolder: jest.fn(),
  deleteFolder: jest.fn(),
  getFolder: jest.fn(),
  getAllFolders: jest.fn(),
  updateItemPosition: jest.fn(),
  removeItemPosition: jest.fn(),
  getItemPositions: jest.fn(),
  encodeStateAsUpdate: jest.fn().mockReturnValue(new Uint8Array([1, 2, 3])),
  destroy: jest.fn(),
  doc: {},
};

// Mock @notecove/shared - keep buildSmartFolderQuery real, mock SmartFolderDoc
jest.mock('@notecove/shared', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@notecove/shared');
  return {
    ...actual,
    SmartFolderDoc: jest.fn().mockImplementation(() => mockSmartFolderDocInstance),
  };
});

import { ipcMain } from 'electron';
import {
  registerSmartFolderHandlers,
  unregisterSmartFolderHandlers,
} from '../smart-folder-handlers';
import { EventBus } from '../../../events/event-bus';
import type { NotecoveEvent } from '../../../events/event-types';

function createMockFilterConfig(): FilterConfig {
  return {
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
  };
}

function createMockSortConfig(): SortConfig {
  return { field: 'modified', direction: 'desc' };
}

function createMockSmartFolder(overrides: Partial<SmartFolder> = {}): SmartFolder {
  return {
    id: 'sf-new',
    name: 'Test Smart Folder',
    icon: 'star',
    filter: createMockFilterConfig(),
    sort: createMockSortConfig(),
    sdId: 'sd-1',
    created: 1000,
    modified: 2000,
    deleted: false,
    order: 0,
    ...overrides,
  };
}

function createMockSmartFolderCache(overrides: Partial<SmartFolderCache> = {}): SmartFolderCache {
  return {
    id: 'sf-1',
    sdId: 'sd-1',
    name: 'Test Smart Folder',
    icon: 'star',
    filterJson: JSON.stringify(createMockFilterConfig()),
    sortJson: JSON.stringify(createMockSortConfig()),
    created: 1000,
    modified: 2000,
    deleted: false,
    order: 0,
    ...overrides,
  };
}

function createMockContext(): {
  ctx: HandlerContext;
  smartFolderRepo: {
    getSmartFolder: jest.Mock;
    getSmartFoldersBySd: jest.Mock;
    getAllSmartFolders: jest.Mock;
    upsertSmartFolder: jest.Mock;
    deleteSmartFolder: jest.Mock;
    executeQuery: jest.Mock;
    getQueryCount: jest.Mock;
    upsertItemPosition: jest.Mock;
    deleteItemPosition: jest.Mock;
    deleteAllItemPositions: jest.Mock;
    getItemPositions: jest.Mock;
    syncFromCRDT: jest.Mock;
  };
  eventBus: EventBus;
} {
  const smartFolderRepo = {
    getSmartFolder: jest.fn().mockResolvedValue(null),
    getSmartFoldersBySd: jest.fn().mockResolvedValue([]),
    getAllSmartFolders: jest.fn().mockResolvedValue([]),
    upsertSmartFolder: jest.fn(),
    deleteSmartFolder: jest.fn(),
    executeQuery: jest.fn().mockResolvedValue([]),
    getQueryCount: jest.fn().mockResolvedValue(0),
    upsertItemPosition: jest.fn(),
    deleteItemPosition: jest.fn(),
    deleteAllItemPositions: jest.fn(),
    getItemPositions: jest.fn().mockResolvedValue([]),
    syncFromCRDT: jest.fn(),
  };

  const database = {
    getSmartFolderRepository: jest.fn().mockReturnValue(smartFolderRepo),
  };

  const crdtManager = {
    loadSmartFolderDoc: jest.fn().mockResolvedValue(mockSmartFolderDocInstance),
    syncSmartFoldersToCache: jest.fn().mockResolvedValue(undefined),
  };

  const eventBus = new EventBus();

  const ctx = {
    database,
    crdtManager,
    storageManager: {},
    broadcastToAll: jest.fn(),
    configManager: {},
    diagnosticsManager: {},
    backupManager: {},
    profileId: 'test-profile',
    createWindow: jest.fn(),
    discoverImageAcrossSDs: jest.fn(),
    eventBus,
  } as unknown as HandlerContext;

  return { ctx, smartFolderRepo, eventBus };
}

function getRegisteredHandler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const calls = (ipcMain.handle as jest.Mock).mock.calls;
  const match = calls.find((call: unknown[]) => call[0] === channel);
  if (!match) {
    throw new Error(`No handler registered for channel: ${channel}`);
  }
  return match[1] as (...args: unknown[]) => Promise<unknown>;
}

describe('SmartFolderHandlers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Reset mock SmartFolderDoc defaults
    mockSmartFolderDocInstance.createFolder.mockReturnValue(createMockSmartFolder());
    mockSmartFolderDocInstance.getFolder.mockReturnValue(createMockSmartFolder());
    mockSmartFolderDocInstance.getAllFolders.mockReturnValue([createMockSmartFolder()]);
    mockSmartFolderDocInstance.getItemPositions.mockReturnValue({});
  });

  describe('registerSmartFolderHandlers', () => {
    it('should register all expected IPC channels', () => {
      const { ctx } = createMockContext();
      registerSmartFolderHandlers(ctx);

      const expectedChannels = [
        'smart-folder:list',
        'smart-folder:listAll',
        'smart-folder:get',
        'smart-folder:create',
        'smart-folder:update',
        'smart-folder:delete',
        'smart-folder:query',
        'smart-folder:count',
        'smart-folder:update-position',
        'smart-folder:duplicate',
        'smart-folder:reorder',
        'smart-folder:queryDirect',
        'smart-folder:countDirect',
      ];

      for (const channel of expectedChannels) {
        expect(ipcMain.handle).toHaveBeenCalledWith(channel, expect.any(Function));
      }
    });
  });

  describe('unregisterSmartFolderHandlers', () => {
    it('should unregister all IPC channels', () => {
      unregisterSmartFolderHandlers();

      const expectedChannels = [
        'smart-folder:list',
        'smart-folder:listAll',
        'smart-folder:get',
        'smart-folder:create',
        'smart-folder:update',
        'smart-folder:delete',
        'smart-folder:query',
        'smart-folder:count',
        'smart-folder:update-position',
        'smart-folder:duplicate',
        'smart-folder:reorder',
        'smart-folder:queryDirect',
        'smart-folder:countDirect',
      ];

      for (const channel of expectedChannels) {
        expect(ipcMain.removeHandler).toHaveBeenCalledWith(channel);
      }
    });
  });

  describe('smart-folder:list', () => {
    it('should return smart folders for an SD from the cache', async () => {
      const { ctx, smartFolderRepo } = createMockContext();
      const cached = [createMockSmartFolderCache()];
      smartFolderRepo.getSmartFoldersBySd.mockResolvedValue(cached);

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:list');
      const result = await handler({}, 'sd-1');

      expect(smartFolderRepo.getSmartFoldersBySd).toHaveBeenCalledWith('sd-1');
      expect(result).toEqual(cached);
    });
  });

  describe('smart-folder:get', () => {
    it('should return a smart folder by id', async () => {
      const { ctx, smartFolderRepo } = createMockContext();
      const cached = createMockSmartFolderCache();
      smartFolderRepo.getSmartFolder.mockResolvedValue(cached);

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:get');
      const result = await handler({}, 'sf-1');

      expect(smartFolderRepo.getSmartFolder).toHaveBeenCalledWith('sf-1');
      expect(result).toEqual(cached);
    });

    it('should return null for non-existent folder', async () => {
      const { ctx } = createMockContext();
      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:get');
      const result = await handler({}, 'nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('smart-folder:query', () => {
    it('should execute query from smart folder filter config', async () => {
      const { ctx, smartFolderRepo } = createMockContext();
      const cached = createMockSmartFolderCache();
      smartFolderRepo.getSmartFolder.mockResolvedValue(cached);
      smartFolderRepo.executeQuery.mockResolvedValue([
        { id: 'note-1', item_type: 'note', title: 'Test' },
      ]);

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:query');
      const result = await handler({}, 'sf-1');

      expect(smartFolderRepo.getSmartFolder).toHaveBeenCalledWith('sf-1');
      expect(smartFolderRepo.executeQuery).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(Array)
      );
      expect(result).toHaveLength(1);
    });

    it('should throw for non-existent smart folder', async () => {
      const { ctx } = createMockContext();
      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:query');

      await expect(handler({}, 'nonexistent')).rejects.toThrow('Smart folder not found');
    });

    it('should support pagination limit', async () => {
      const { ctx, smartFolderRepo } = createMockContext();
      smartFolderRepo.getSmartFolder.mockResolvedValue(createMockSmartFolderCache());
      smartFolderRepo.executeQuery.mockResolvedValue([]);

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:query');
      await handler({}, 'sf-1', 10);

      expect(smartFolderRepo.executeQuery).toHaveBeenCalled();
    });
  });

  describe('smart-folder:count', () => {
    it('should return count of matching items', async () => {
      const { ctx, smartFolderRepo } = createMockContext();
      smartFolderRepo.getSmartFolder.mockResolvedValue(createMockSmartFolderCache());
      smartFolderRepo.getQueryCount.mockResolvedValue(42);

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:count');
      const result = await handler({}, 'sf-1');

      expect(result).toBe(42);
    });

    it('should throw for non-existent smart folder', async () => {
      const { ctx } = createMockContext();
      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:count');

      await expect(handler({}, 'nonexistent')).rejects.toThrow('Smart folder not found');
    });
  });

  describe('smart-folder:create', () => {
    it('should create via CRDT singleton and broadcast', async () => {
      const { ctx } = createMockContext();

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:create');
      const result = await handler(
        {},
        'sd-1',
        'My Folder',
        'star',
        createMockFilterConfig(),
        createMockSortConfig()
      );

      // Should use CRDTManager's singleton doc
      expect(
        (ctx as unknown as { crdtManager: { loadSmartFolderDoc: jest.Mock } }).crdtManager
          .loadSmartFolderDoc
      ).toHaveBeenCalledWith('sd-1');
      expect(mockSmartFolderDocInstance.createFolder).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'My Folder', icon: 'star', sdId: 'sd-1' })
      );
      // No explicit save/sync needed - SmartFolderManager handles it
      expect((ctx as unknown as { broadcastToAll: jest.Mock }).broadcastToAll).toHaveBeenCalledWith(
        'smart_folder.updated',
        expect.objectContaining({ sdId: 'sd-1', operation: 'create' })
      );
      expect(result).toBeDefined();
    });

    it('should throw when name is empty', async () => {
      const { ctx } = createMockContext();
      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:create');

      await expect(
        handler({}, 'sd-1', '', 'star', createMockFilterConfig(), createMockSortConfig())
      ).rejects.toThrow('name cannot be empty');
    });
  });

  describe('smart-folder:update', () => {
    it('should update via CRDT singleton and broadcast', async () => {
      const { ctx } = createMockContext();

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:update');
      await handler({}, 'sf-1', 'sd-1', { name: 'Updated Name' });

      expect(mockSmartFolderDocInstance.updateFolder).toHaveBeenCalledWith('sf-1', {
        name: 'Updated Name',
      });
      expect((ctx as unknown as { broadcastToAll: jest.Mock }).broadcastToAll).toHaveBeenCalledWith(
        'smart_folder.updated',
        expect.objectContaining({ sdId: 'sd-1', operation: 'update' })
      );
    });
  });

  describe('smart-folder:delete', () => {
    it('should soft-delete via CRDT singleton, clean up positions, and broadcast', async () => {
      const { ctx, smartFolderRepo } = createMockContext();

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:delete');
      await handler({}, 'sf-1', 'sd-1');

      expect(mockSmartFolderDocInstance.deleteFolder).toHaveBeenCalledWith('sf-1');
      expect(smartFolderRepo.deleteAllItemPositions).toHaveBeenCalledWith('sf-1');
      expect((ctx as unknown as { broadcastToAll: jest.Mock }).broadcastToAll).toHaveBeenCalledWith(
        'smart_folder.updated',
        expect.objectContaining({ sdId: 'sd-1', operation: 'delete' })
      );
    });
  });

  describe('smart-folder:duplicate', () => {
    it('should create a copy with "(copy)" suffix', async () => {
      const { ctx, smartFolderRepo } = createMockContext();
      smartFolderRepo.getSmartFolder.mockResolvedValue(createMockSmartFolderCache());

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:duplicate');
      const result = await handler({}, 'sf-1', 'sd-1');

      expect(mockSmartFolderDocInstance.createFolder).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Test Smart Folder (copy)' })
      );
      expect((ctx as unknown as { broadcastToAll: jest.Mock }).broadcastToAll).toHaveBeenCalledWith(
        'smart_folder.updated',
        expect.objectContaining({ sdId: 'sd-1', operation: 'create' })
      );
      expect(result).toBeDefined();
    });

    it('should throw for non-existent smart folder', async () => {
      const { ctx } = createMockContext();
      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:duplicate');

      await expect(handler({}, 'nonexistent', 'sd-1')).rejects.toThrow('Smart folder not found');
    });
  });

  describe('smart-folder:update-position', () => {
    it('should update position in CRDT, sync to cache, and broadcast', async () => {
      const { ctx, smartFolderRepo } = createMockContext();

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:update-position');
      await handler({}, 'sf-1', 'sd-1', 'item-1', 'note', 'a0');

      expect(mockSmartFolderDocInstance.updateItemPosition).toHaveBeenCalledWith(
        'sf-1',
        'item-1',
        'a0'
      );
      expect(smartFolderRepo.upsertItemPosition).toHaveBeenCalledWith(
        'sf-1',
        'item-1',
        'note',
        'a0'
      );
      expect((ctx as unknown as { broadcastToAll: jest.Mock }).broadcastToAll).toHaveBeenCalledWith(
        'smart_folder.updated',
        expect.objectContaining({ sdId: 'sd-1', operation: 'update-position' })
      );
    });
  });

  describe('smart-folder:queryDirect', () => {
    it('should execute query from raw filter/sort config', async () => {
      const { ctx, smartFolderRepo } = createMockContext();
      smartFolderRepo.executeQuery.mockResolvedValue([
        { id: 'note-1', item_type: 'note', title: 'Test' },
      ]);

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:queryDirect');
      const result = await handler({}, createMockFilterConfig(), createMockSortConfig(), 10);

      expect(smartFolderRepo.executeQuery).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(Array)
      );
      expect(result).toHaveLength(1);
    });

    it('should work without limit', async () => {
      const { ctx, smartFolderRepo } = createMockContext();
      smartFolderRepo.executeQuery.mockResolvedValue([]);

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:queryDirect');
      const result = await handler({}, createMockFilterConfig(), createMockSortConfig());

      expect(smartFolderRepo.executeQuery).toHaveBeenCalled();
      expect(result).toEqual([]);
    });
  });

  describe('smart-folder:countDirect', () => {
    it('should return count from raw filter/sort config', async () => {
      const { ctx, smartFolderRepo } = createMockContext();
      smartFolderRepo.getQueryCount.mockResolvedValue(42);

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:countDirect');
      const result = await handler({}, createMockFilterConfig(), createMockSortConfig());

      expect(smartFolderRepo.getQueryCount).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(Array)
      );
      expect(result).toBe(42);
    });
  });

  describe('EventBus emit coverage', () => {
    function captureEmits(eventBus: EventBus): NotecoveEvent[] {
      const events: NotecoveEvent[] = [];
      eventBus.on('*', (evt) => events.push(evt));
      return events;
    }

    it('emits smart_folder.created on create', async () => {
      const { ctx, eventBus } = createMockContext();
      const events = captureEmits(eventBus);

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:create');
      await handler(
        {},
        'sd-1',
        'My Folder',
        'star',
        createMockFilterConfig(),
        createMockSortConfig()
      );

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'smart_folder.created',
        source: 'local',
        item: { type: 'smart_folder', id: 'sf-new' },
        payload: expect.objectContaining({ sdId: 'sd-1' }),
      });
    });

    it('emits smart_folder.modified on update', async () => {
      const { ctx, eventBus } = createMockContext();
      const events = captureEmits(eventBus);

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:update');
      await handler({}, 'sf-1', 'sd-1', { name: 'Renamed' });

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'smart_folder.modified',
        source: 'local',
        item: { type: 'smart_folder', id: 'sf-1' },
      });
    });

    it('emits smart_folder.deleted on delete', async () => {
      const { ctx, eventBus } = createMockContext();
      const events = captureEmits(eventBus);

      registerSmartFolderHandlers(ctx);
      const handler = getRegisteredHandler('smart-folder:delete');
      await handler({}, 'sf-1', 'sd-1');

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'smart_folder.deleted',
        source: 'local',
        item: { type: 'smart_folder', id: 'sf-1' },
      });
    });
  });
});
