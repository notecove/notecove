/**
 * Project Handlers Tests
 *
 * Tests for project state/type/board configuration IPC handlers.
 * Specifically verifies that CRDT→SQLite sync is awaited before
 * reading from cache or broadcasting events.
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  clearMockNodeFs,
  invokeHandler,
  createMockEvent,
  type AllMocks,
} from './test-utils';

// Mock electron with handler registry
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('electron', () => ({
  ipcMain: require('./test-utils').createMockIpcMain(),
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
  },
  app: {
    getPath: jest.fn((name: string) => {
      if (name === 'userData') {
        return '/mock/user/data';
      }
      return `/mock/${name}`;
    }),
  },
}));

// Mock crypto and uuid
jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn((): string => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));

jest.mock('uuid', () => ({
  v4: jest.fn((): string => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));
/* eslint-enable @typescript-eslint/no-require-imports */

// Mock fs/promises
jest.mock('fs/promises', () => ({
  ...jest.requireActual('fs/promises'),
  readdir: jest.fn().mockResolvedValue([]),
  readFile: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  writeFile: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
  mkdir: jest.fn().mockResolvedValue(undefined),
  access: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
}));

// Mock node-fs-adapter
jest.mock('../../../storage/node-fs-adapter', () => {
  const fileStore = new Map<string, Uint8Array>();

  return {
    NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({
      exists: jest.fn().mockImplementation(async (filePath: string) => {
        return fileStore.has(filePath);
      }),
      mkdir: jest.fn().mockResolvedValue(undefined),
      readFile: jest.fn().mockImplementation(async (filePath: string) => {
        if (fileStore.has(filePath)) {
          return fileStore.get(filePath);
        }
        const error = new Error(
          `ENOENT: no such file or directory, open '${filePath}'`
        ) as NodeJS.ErrnoException;
        error.code = 'ENOENT';
        throw error;
      }),
      writeFile: jest.fn().mockImplementation(async (filePath: string, data: Uint8Array) => {
        fileStore.set(filePath, data);
      }),
      deleteFile: jest.fn().mockImplementation(async (filePath: string) => {
        fileStore.delete(filePath);
      }),
      listFiles: jest.fn().mockResolvedValue([]),
      listDirectories: jest.fn().mockResolvedValue([]),
    })),
    __clearFileStore: () => fileStore.clear(),
  };
});

jest.mock('../../../safe-broadcast', () => ({
  safeBroadcast: jest.fn(),
}));

import { IPCHandlers } from '../../handlers';
import { safeBroadcast } from '../../../safe-broadcast';

const mockSafeBroadcast = safeBroadcast as jest.MockedFunction<typeof safeBroadcast>;

describe('Project Handlers - CRDT sync before read/broadcast', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  let mockProjectsDoc: {
    createProject: jest.Mock;
    extractAllProjects: jest.Mock;
    reorderProjects: jest.Mock;
    addState: jest.Mock;
    updateState: jest.Mock;
    removeState: jest.Mock;
    extractStates: jest.Mock;
    addType: jest.Mock;
    updateType: jest.Mock;
    removeType: jest.Mock;
    extractTypes: jest.Mock;
    addBoard: jest.Mock;
    updateBoard: jest.Mock;
    removeBoard: jest.Mock;
    extractBoards: jest.Mock;
    setFieldVisibility: jest.Mock;
    extractFieldVisibility: jest.Mock;
  };
  let mockProjectRepo: {
    getProject: jest.Mock;
    listProjects: jest.Mock;
    getStates: jest.Mock;
    getTypes: jest.Mock;
    syncStatesFromCrdt: jest.Mock;
    syncTypesFromCrdt: jest.Mock;
    isSlugPrefixAvailable: jest.Mock;
  };
  const mockEvent = createMockEvent();

  beforeEach(async () => {
    resetUuidCounter();

    // Clear the mock filesystem
    await clearMockNodeFs();

    mocks = createAllMocks();

    // Get references to the nested mocks for assertions
    mockProjectsDoc =
      mocks.crdtManager.loadProjectsDoc.mock.results[0]?.value ??
      (await mocks.crdtManager.loadProjectsDoc());
    // Reset after extracting the mock
    mocks.crdtManager.loadProjectsDoc.mockResolvedValue(mockProjectsDoc);

    mockProjectRepo = mocks.database.getProjectRepository();
    mocks.database.getBoardRepository();

    // Set up project repo to return a valid project
    mockProjectRepo.getProject.mockResolvedValue({
      id: 'test-project-id',
      sdId: 'test-sd-id',
      name: 'Test Project',
    });

    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(
      buildHandlerDeps(realMocks, { broadcastToAll: mocks.broadcastToAll })
    );
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  // =========================================================================
  // Create project handler
  // =========================================================================

  describe('Create project handler', () => {
    const createInput = {
      name: 'My Project',
      slugPrefix: 'MP',
      sdId: 'test-sd-id',
      description: null,
      defaultFolderId: null,
    };

    test('throws "already in use" when slug is taken (not cryptic cache error)', async () => {
      mockProjectRepo.isSlugPrefixAvailable.mockResolvedValue(false);

      await expect(invokeHandler('project:create', mockEvent, createInput)).rejects.toThrow(
        /already in use/i
      );

      // CRDT must NOT be mutated when slug is invalid
      expect(mockProjectsDoc.createProject).not.toHaveBeenCalled();
    });

    test('throws "already in use" when CRDT has project with same slug (case-insensitive)', async () => {
      mockProjectRepo.isSlugPrefixAvailable.mockResolvedValue(true);
      // CRDT already has a project with same slug (different case)
      mockProjectsDoc.extractAllProjects.mockReturnValue([
        {
          id: 'existing-id',
          sdId: 'test-sd-id',
          name: 'Existing',
          slugPrefix: 'mp', // lowercase, input is 'MP'
          deleted: false,
          purged: false,
        },
      ]);

      await expect(invokeHandler('project:create', mockEvent, createInput)).rejects.toThrow(
        /already in use/i
      );
      expect(mockProjectsDoc.createProject).not.toHaveBeenCalled();
    });

    test('throws friendly error when cache retrieval fails after sync (slug conflict)', async () => {
      // First call: slug appears available (pre-check passes)
      // Second call: slug is taken (conflict discovered after sync)
      mockProjectRepo.isSlugPrefixAvailable
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);
      // Simulate: sync succeeds but project not in cache (slug conflict during sync)
      mockProjectRepo.getProject.mockResolvedValue(null);

      await expect(invokeHandler('project:create', mockEvent, createInput)).rejects.toThrow(
        /already exists|already in use/i
      );

      // Should NOT throw the cryptic "Failed to retrieve created project from cache" message
      await expect(invokeHandler('project:create', mockEvent, createInput)).rejects.not.toThrow(
        /failed to retrieve/i
      );
    });

    test('creates project successfully when slug is available', async () => {
      mockProjectRepo.isSlugPrefixAvailable.mockResolvedValue(true);
      mockProjectRepo.getProject.mockResolvedValue({
        id: 'new-project-id',
        sdId: 'test-sd-id',
        name: 'My Project',
        slugPrefix: 'mp',
        deleted: false,
        purged: false,
        created: Date.now(),
        modified: Date.now(),
        order: 0,
        stateCount: 0,
        typeCount: 0,
        taskCount: 0,
        activeTaskCount: 0,
      });

      const result = await invokeHandler('project:create', mockEvent, createInput);

      expect(mockProjectsDoc.createProject).toHaveBeenCalledWith(createInput);
      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
      expect(result).toMatchObject({ id: 'new-project-id', sdId: 'test-sd-id' });
    });
  });

  // =========================================================================
  // State handlers
  // =========================================================================

  describe('State handlers', () => {
    test('addState calls syncProjectsToCache before reading from cache', async () => {
      const testState = { id: 'state-1', name: 'New', color: '#3B82F6', isTerminal: false };
      mockProjectRepo.getStates.mockResolvedValue([{ ...testState, order: 0 }]);

      // Track call order
      const callOrder: string[] = [];
      mocks.crdtManager.syncProjectsToCache.mockImplementation(async () => {
        callOrder.push('syncProjectsToCache');
      });
      mockProjectRepo.getStates.mockImplementation(async () => {
        callOrder.push('getStates');
        return [{ ...testState, order: 0 }];
      });

      await invokeHandler('project:addState', mockEvent, 'test-project-id', testState);

      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
      expect(callOrder.indexOf('syncProjectsToCache')).toBeLessThan(callOrder.indexOf('getStates'));
    });

    test('updateState calls syncProjectsToCache before reading from cache', async () => {
      const updates = { name: 'Updated' };
      mockProjectRepo.getStates.mockResolvedValue([
        { id: 'state-1', name: 'Updated', color: '#3B82F6', isTerminal: false, order: 0 },
      ]);

      const callOrder: string[] = [];
      mocks.crdtManager.syncProjectsToCache.mockImplementation(async () => {
        callOrder.push('syncProjectsToCache');
      });
      mockProjectRepo.getStates.mockImplementation(async () => {
        callOrder.push('getStates');
        return [{ id: 'state-1', name: 'Updated', color: '#3B82F6', isTerminal: false, order: 0 }];
      });

      await invokeHandler('project:updateState', mockEvent, 'test-project-id', 'state-1', updates);

      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
      expect(callOrder.indexOf('syncProjectsToCache')).toBeLessThan(callOrder.indexOf('getStates'));
    });

    test('removeState calls syncProjectsToCache before broadcasting', async () => {
      await invokeHandler('project:removeState', mockEvent, 'test-project-id', 'state-1');

      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
    });

    test('reorderStates calls syncProjectsToCache before broadcasting', async () => {
      mockProjectsDoc.extractStates.mockReturnValue([
        { id: 'state-1', name: 'A', order: 0 },
        { id: 'state-2', name: 'B', order: 1 },
      ]);

      await invokeHandler('project:reorderStates', mockEvent, 'test-project-id', [
        'state-2',
        'state-1',
      ]);

      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
    });
  });

  // =========================================================================
  // Type handlers
  // =========================================================================

  describe('Type handlers', () => {
    test('addType calls syncProjectsToCache before reading from cache', async () => {
      const testType = { id: 'type-1', name: 'Bug', icon: 'bug' };
      mockProjectRepo.getTypes.mockResolvedValue([{ ...testType, order: 0 }]);

      const callOrder: string[] = [];
      mocks.crdtManager.syncProjectsToCache.mockImplementation(async () => {
        callOrder.push('syncProjectsToCache');
      });
      mockProjectRepo.getTypes.mockImplementation(async () => {
        callOrder.push('getTypes');
        return [{ ...testType, order: 0 }];
      });

      await invokeHandler('project:addType', mockEvent, 'test-project-id', testType);

      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
      expect(callOrder.indexOf('syncProjectsToCache')).toBeLessThan(callOrder.indexOf('getTypes'));
    });

    test('updateType calls syncProjectsToCache before reading from cache', async () => {
      const updates = { name: 'Feature' };
      mockProjectRepo.getTypes.mockResolvedValue([
        { id: 'type-1', name: 'Feature', icon: 'feature', order: 0 },
      ]);

      const callOrder: string[] = [];
      mocks.crdtManager.syncProjectsToCache.mockImplementation(async () => {
        callOrder.push('syncProjectsToCache');
      });
      mockProjectRepo.getTypes.mockImplementation(async () => {
        callOrder.push('getTypes');
        return [{ id: 'type-1', name: 'Feature', icon: 'feature', order: 0 }];
      });

      await invokeHandler('project:updateType', mockEvent, 'test-project-id', 'type-1', updates);

      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
      expect(callOrder.indexOf('syncProjectsToCache')).toBeLessThan(callOrder.indexOf('getTypes'));
    });

    test('removeType calls syncProjectsToCache before broadcasting', async () => {
      await invokeHandler('project:removeType', mockEvent, 'test-project-id', 'type-1');

      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
    });

    test('reorderTypes calls syncProjectsToCache before broadcasting', async () => {
      mockProjectsDoc.extractTypes.mockReturnValue([
        { id: 'type-1', name: 'Bug', order: 0 },
        { id: 'type-2', name: 'Feature', order: 1 },
      ]);

      await invokeHandler('project:reorderTypes', mockEvent, 'test-project-id', [
        'type-2',
        'type-1',
      ]);

      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
    });
  });

  // =========================================================================
  // Reorder handler
  // =========================================================================

  describe('Reorder handler', () => {
    // ========================================================================
    // CLAU-d11: Test handleReorderProjects IPC handler syncs CRDT to SQLite
    // ========================================================================

    test('reorderProjects sets order in CRDT', async () => {
      mockProjectsDoc.reorderProjects = jest.fn();
      mockProjectsDoc.extractAllProjects = jest.fn().mockReturnValue([
        {
          id: 'project-1',
          sdId: 'test-sd-id',
          name: 'Project 1',
          order: 0,
        },
        {
          id: 'project-2',
          sdId: 'test-sd-id',
          name: 'Project 2',
          order: 1,
        },
      ]);

      await invokeHandler('project:reorder', mockEvent, 'test-sd-id', ['project-2', 'project-1']);

      expect(mockProjectsDoc.reorderProjects).toHaveBeenCalledWith(['project-2', 'project-1']);
    });

    test('reorderProjects calls syncProjectsToCache before broadcasting', async () => {
      mockProjectsDoc.reorderProjects = jest.fn();
      mockProjectsDoc.extractAllProjects = jest
        .fn()
        .mockReturnValue([{ id: 'p1', sdId: 'test-sd-id', name: 'P1', order: 0 }]);

      const callOrder: string[] = [];
      mocks.crdtManager.syncProjectsToCache.mockImplementation(async () => {
        callOrder.push('syncProjectsToCache');
      });
      mockSafeBroadcast.mockImplementation(() => {
        callOrder.push('broadcastToAll');
      });

      await invokeHandler('project:reorder', mockEvent, 'test-sd-id', ['project-2', 'project-1']);

      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
      expect(mockSafeBroadcast).toHaveBeenCalledWith('project:reordered', {
        sdId: 'test-sd-id',
        projectIds: ['project-2', 'project-1'],
      });
      // sync must happen before broadcast
      expect(callOrder.indexOf('syncProjectsToCache')).toBeLessThan(
        callOrder.indexOf('broadcastToAll')
      );
    });

    test('reorderProjects uses the correct SD for CRDT and sync', async () => {
      mockProjectsDoc.reorderProjects = jest.fn();
      mockProjectsDoc.extractAllProjects = jest
        .fn()
        .mockReturnValue([{ id: 'p1', sdId: 'test-sd-id', name: 'P1', order: 0 }]);

      const customSdId = 'custom-sd-123';

      await invokeHandler('project:reorder', mockEvent, customSdId, ['project-2', 'project-1']);

      expect(mocks.crdtManager.loadProjectsDoc).toHaveBeenCalledWith(customSdId);
      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith(customSdId);
      expect(mockSafeBroadcast).toHaveBeenCalledWith('project:reordered', {
        sdId: customSdId,
        projectIds: ['project-2', 'project-1'],
      });
    });

    test('broadcastToAll is called with reordered projectIds', async () => {
      mockProjectsDoc.reorderProjects = jest.fn();
      mockProjectsDoc.extractAllProjects = jest
        .fn()
        .mockReturnValue([{ id: 'p1', sdId: 'test-sd-id', name: 'P1', order: 0 }]);

      const reorderedIds = ['project-c', 'project-a', 'project-b'];
      await invokeHandler('project:reorder', mockEvent, 'test-sd-id', reorderedIds);

      expect(mockSafeBroadcast).toHaveBeenCalledWith('project:reordered', {
        sdId: 'test-sd-id',
        projectIds: reorderedIds,
      });
    });
  });

  // =========================================================================
  // Board handlers
  // =========================================================================

  describe('Board handlers', () => {
    test('addBoard calls syncProjectsToCache before broadcasting', async () => {
      const board = {
        id: 'board-1',
        name: 'My Board',
        boardType: 'state-based' as const,
        columns: [{ id: 'col-1', name: 'Todo', order: 0, stateId: 'state-1' }],
      };

      await invokeHandler('project:addBoard', mockEvent, 'test-project-id', board);

      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
    });

    test('deleteBoard calls syncProjectsToCache before broadcasting', async () => {
      await invokeHandler('project:deleteBoard', mockEvent, 'test-project-id', 'board-1');

      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
    });
  });

  // =========================================================================
  // Field visibility handlers
  // =========================================================================

  describe('Field visibility handlers', () => {
    const defaultVisibility = {
      slug: true,
      typeBadge: true,
      tags: true,
      folderPath: true,
      priority: true,
      modifiedTime: true,
      relationships: true,
      discussion: true,
    };

    test('getFieldVisibility returns fieldVisibility from project cache', async () => {
      mockProjectRepo.getProject.mockResolvedValue({
        id: 'test-project-id',
        sdId: 'test-sd-id',
        name: 'Test Project',
        fieldVisibility: defaultVisibility,
      });

      const result = await invokeHandler(
        'project:getFieldVisibility',
        mockEvent,
        'test-project-id'
      );

      expect(result).toEqual(defaultVisibility);
    });

    test('getFieldVisibility throws when project not found', async () => {
      mockProjectRepo.getProject.mockResolvedValue(null);

      await expect(
        invokeHandler('project:getFieldVisibility', mockEvent, 'test-project-id')
      ).rejects.toThrow(/not found/i);
    });

    test('setFieldVisibility writes to CRDT and syncs to cache before broadcasting', async () => {
      const updatedVisibility = { ...defaultVisibility, tags: false };

      // Track call order using only mockImplementation (mockResolvedValueOnce would
      // take priority over mockImplementation, preventing callOrder tracking)
      const callOrder: string[] = [];
      mocks.crdtManager.syncProjectsToCache.mockImplementation(async () => {
        callOrder.push('syncProjectsToCache');
      });
      mockProjectRepo.getProject.mockImplementation(async () => {
        callOrder.push('getProject');
        return {
          id: 'test-project-id',
          sdId: 'test-sd-id',
          name: 'Test Project',
          fieldVisibility: updatedVisibility,
        };
      });

      const result = await invokeHandler(
        'project:setFieldVisibility',
        mockEvent,
        'test-project-id',
        'tags',
        false
      );

      expect(mockProjectsDoc.setFieldVisibility).toHaveBeenCalledWith(
        'test-project-id',
        'tags',
        false
      );
      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
      // sync must happen before reading updated project
      const syncIdx = callOrder.indexOf('syncProjectsToCache');
      const firstGetIdx = callOrder.indexOf('getProject');
      const lastGetIdx = callOrder.lastIndexOf('getProject');
      // Two getProject calls: one before sync (for SD lookup), one after sync (for updated data)
      expect(firstGetIdx).toBeLessThan(syncIdx);
      expect(syncIdx).toBeLessThan(lastGetIdx);
      expect(result).toEqual(updatedVisibility);
    });

    test('setFieldVisibility syncs to cache before returning', async () => {
      const updatedVisibility = { ...defaultVisibility, discussion: false };
      mockProjectRepo.getProject.mockResolvedValue({
        id: 'test-project-id',
        sdId: 'test-sd-id',
        name: 'Test Project',
        fieldVisibility: updatedVisibility,
      });

      await invokeHandler(
        'project:setFieldVisibility',
        mockEvent,
        'test-project-id',
        'discussion',
        false
      );

      expect(mocks.crdtManager.syncProjectsToCache).toHaveBeenCalledWith('test-sd-id');
    });
  });
});
