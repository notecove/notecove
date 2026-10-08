/**
 * Task Duplicate Handler Tests (TDD RED phase)
 *
 * Tests for task:duplicate IPC handler:
 * - Title computation (TEMPLATE: prefix, Copy of, idempotent Copy of Copy of)
 * - Field copying (state, priority, typeId, parentTaskId preserved; pinned=false; relationships cleared)
 * - CRDT initialization on new task
 * - SQL record creation via insertPreparedTask
 * - task.created broadcast and slug-change broadcast
 */

import * as Y from 'yjs';
import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  hasHandler,
  invokeHandler,
  createMockNoteDoc,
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
      if (name === 'userData') return '/mock/user/data';
      return `/mock/${name}`;
    }),
  },
}));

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

// CRDT directory copy goes through the SD-aware copy helper
jest.mock('../../../storage/sd-copy', () => ({
  copySdDir: jest.fn().mockResolvedValue(undefined),
  writeSdTextFile: jest.fn().mockResolvedValue(undefined),
}));

// Mock fs/promises
jest.mock('fs/promises', () => ({
  cp: jest.fn().mockResolvedValue(undefined),
  mkdir: jest.fn().mockResolvedValue(undefined),
  writeFile: jest.fn().mockResolvedValue(undefined),
  rm: jest.fn().mockResolvedValue(undefined),
  access: jest.fn().mockResolvedValue(undefined),
  readdir: jest.fn().mockResolvedValue([]),
  stat: jest.fn().mockResolvedValue({ isDirectory: () => false }),
}));

// Mock NodeFileSystemAdapter so SyncDirectoryStructure.initializeTask doesn't
// hit the real filesystem (same pattern used in misc-handlers.test.ts)
jest.mock('../../../storage/node-fs-adapter', () => {
  const path = jest.requireActual('path') as typeof import('path');
  return {
    NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({
      exists: jest.fn().mockResolvedValue(false),
      mkdir: jest.fn().mockResolvedValue(undefined),
      readFile: jest.fn().mockResolvedValue(new Uint8Array()),
      writeFile: jest.fn().mockResolvedValue(undefined),
      listDir: jest.fn().mockResolvedValue([]),
      deleteFile: jest.fn().mockResolvedValue(undefined),
      copyFile: jest.fn().mockResolvedValue(undefined),
      copyDir: jest.fn().mockResolvedValue(undefined),
      rename: jest.fn().mockResolvedValue(undefined),
      stat: jest.fn().mockResolvedValue({ size: 0, isDirectory: () => false }),
      joinPath: jest.fn().mockImplementation((...segments: string[]) => path.join(...segments)),
    })),
  };
});

// Import handlers to register them
import { IPCHandlers } from '../../handlers';

// Import the exported title helper (will exist after Step 2 implementation)
import { computeDuplicateTitle } from '../../handlers/task-handlers';

// ---------------------------------------------------------------------------
// Shared test fixtures
// ---------------------------------------------------------------------------

function makeSourceTask(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'source-task-id',
    sdId: 'test-sd',
    projectId: 'test-project',
    folderId: 'test-folder',
    stateId: 'in-progress',
    priority: 2,
    typeId: 'feature',
    typeIds: ['feature'],
    parentTaskId: 'parent-task-id',
    assigneeId: 'user-1',
    title: 'My Task',
    created: 1000000,
    modified: 1000000,
    deleted: false,
    pinned: true, // pinned should NOT be copied
    contentPreview: 'Some preview',
    listPosition: 'a0',
    slug: { short: 'TEST-1', full: 'TEST-1:source' },
    ...overrides,
  };
}

function makePrepared(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'new-task-id',
    sdId: 'test-sd',
    folderId: 'test-folder',
    stateId: 'in-progress',
    priority: 2,
    title: 'Copy of My Task',
    projectId: 'test-project',
    typeId: 'feature',
    typeIds: ['feature'],
    parentTaskId: 'parent-task-id',
    assigneeId: 'user-1',
    content: undefined,
    contentPreview: '',
    contentText: '',
    listPosition: 'a1',
    created: 2000000,
    modified: 2000000,
    ...overrides,
  };
}

function makeNewTask(prepared: ReturnType<typeof makePrepared>) {
  return {
    ...prepared,
    deleted: false,
    pinned: false,
    slug: { short: 'TEST-2', full: 'TEST-2:new' },
    stateName: 'In Progress',
    stateColor: '#3B82F6',
    isTerminal: false,
    typeNames: ['Feature'],
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    discoveredFromCount: 0,
    commentCount: 0,
    projectSlugPrefix: 'TEST',
  };
}

// ---------------------------------------------------------------------------
// computeDuplicateTitle unit tests (pure function)
// ---------------------------------------------------------------------------

describe('computeDuplicateTitle', () => {
  it('prepends "Copy of " to a normal title', () => {
    expect(computeDuplicateTitle('My Task')).toBe('Copy of My Task');
  });

  it('does NOT double-prepend if title already starts with "Copy of "', () => {
    expect(computeDuplicateTitle('Copy of My Task')).toBe('Copy of My Task');
  });

  it('strips "TEMPLATE: " prefix and does NOT add "Copy of"', () => {
    expect(computeDuplicateTitle('TEMPLATE: Sprint Template')).toBe('Sprint Template');
  });

  it('handles empty title gracefully', () => {
    expect(computeDuplicateTitle('')).toBe('Copy of ');
  });

  it('handles title that is exactly "TEMPLATE: "', () => {
    expect(computeDuplicateTitle('TEMPLATE: ')).toBe('');
  });
});

// ---------------------------------------------------------------------------
// task:duplicate IPC handler tests
// ---------------------------------------------------------------------------

describe('task:duplicate handler', () => {
  let mocks: AllMocks;
  let realMocks: ReturnType<typeof castMocksToReal>;
  let handlers: IPCHandlers;

  beforeEach(() => {
    jest.clearAllMocks();
    clearHandlerRegistry();
    resetUuidCounter();
    mocks = createAllMocks();
    realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(
      buildHandlerDeps(realMocks, { broadcastToAll: mocks.broadcastToAll })
    );
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  function setupMocks(
    sourceTask: ReturnType<typeof makeSourceTask>,
    prepared: ReturnType<typeof makePrepared>
  ) {
    const newTask = makeNewTask(prepared);
    const mockNoteDoc = createMockNoteDoc();
    mockNoteDoc.initializeNote = jest.fn();

    mocks.database.getStorageDir.mockResolvedValue({
      id: 'test-sd',
      path: '/mock/sd/path',
      name: 'Test SD',
    });

    mocks.database.getTaskRepository.mockReturnValue({
      getTask: jest
        .fn()
        .mockImplementation((id: string) =>
          Promise.resolve(id === sourceTask.id ? sourceTask : id === prepared.id ? newTask : null)
        ),
      prepareTaskCreation: jest.fn().mockResolvedValue(prepared),
      insertPreparedTask: jest.fn().mockResolvedValue(newTask),
      listTasks: jest.fn().mockResolvedValue([newTask]),
    } as any);

    const sourceDoc = new Y.Doc();
    sourceDoc.getXmlFragment('content').insert(0, [new Y.XmlText('task body')]);
    const newDoc = new Y.Doc();

    mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
    mocks.crdtManager.loadNote.mockImplementation((id: string) =>
      Promise.resolve(id === sourceTask.id ? sourceDoc : newDoc)
    );
    mocks.crdtManager.unloadNote.mockResolvedValue(undefined);

    return { newTask, mockNoteDoc, sourceDoc, newDoc };
  }

  it('is registered as a handler', () => {
    expect(hasHandler('task:duplicate')).toBe(true);
  });

  describe('title computation through handler', () => {
    it('uses "Copy of X" title for normal tasks', async () => {
      const source = makeSourceTask({ title: 'Fix Bug' });
      const prepared = makePrepared({ title: 'Copy of Fix Bug' });
      setupMocks(source, prepared);

      const result = await invokeHandler<{ title: string }>('task:duplicate', {}, source.id);

      expect(result.title).toBe('Copy of Fix Bug');
      const taskRepo = mocks.database.getTaskRepository();
      expect(taskRepo.prepareTaskCreation).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Copy of Fix Bug' })
      );
    });

    it('strips "TEMPLATE: " prefix for template tasks', async () => {
      const source = makeSourceTask({ title: 'TEMPLATE: Sprint Plan' });
      const prepared = makePrepared({ title: 'Sprint Plan' });
      setupMocks(source, prepared);

      await invokeHandler('task:duplicate', {}, source.id);

      const taskRepo = mocks.database.getTaskRepository();
      expect(taskRepo.prepareTaskCreation).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Sprint Plan' })
      );
    });
  });

  describe('field copying', () => {
    it('copies stateId, priority, typeId, typeIds, parentTaskId, folderId, assigneeId from source', async () => {
      const source = makeSourceTask();
      const prepared = makePrepared();
      setupMocks(source, prepared);

      await invokeHandler('task:duplicate', {}, source.id);

      const taskRepo = mocks.database.getTaskRepository();
      expect(taskRepo.prepareTaskCreation).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'test-project',
          folderId: 'test-folder',
          stateId: 'in-progress',
          priority: 2,
          typeId: 'feature',
          typeIds: ['feature'],
          parentTaskId: 'parent-task-id',
          assigneeId: 'user-1',
        })
      );
    });

    it('does NOT copy pinned state (new task starts unpinned)', async () => {
      const source = makeSourceTask({ pinned: true });
      const prepared = makePrepared();
      setupMocks(source, prepared);

      const result = await invokeHandler<{ pinned?: boolean }>('task:duplicate', {}, source.id);

      // The new task should not be pinned (pinned=false by default in prepareTaskCreation)
      expect(result.pinned).toBeFalsy();
    });
  });

  describe('CRDT initialization', () => {
    it('does not copy the source CRDT directory (no inherited log files; issue #12)', async () => {
      const fsp = await import('fs/promises');
      const source = makeSourceTask();
      const prepared = makePrepared();
      setupMocks(source, prepared);
      (fsp.cp as jest.Mock).mockClear();

      await invokeHandler('task:duplicate', {}, source.id);

      expect(fsp.cp).not.toHaveBeenCalled();
    });

    it('seeds the copy from the source current state and releases the source', async () => {
      const source = makeSourceTask();
      const prepared = makePrepared();
      const { newDoc } = setupMocks(source, prepared);

      await invokeHandler('task:duplicate', {}, source.id);

      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith('source-task-id', 'test-sd', true);
      expect(mocks.crdtManager.unloadNote).toHaveBeenCalledWith('source-task-id');
      expect((newDoc.getXmlFragment('content').get(0) as Y.XmlText).toString()).toBe('task body');
    });

    it('releases the source task even when duplication fails later', async () => {
      const source = makeSourceTask();
      const prepared = makePrepared();
      setupMocks(source, prepared);
      mocks.crdtManager.unloadNote.mockImplementation((id: string) =>
        id === 'new-task-id' ? Promise.reject(new Error('disk full')) : Promise.resolve()
      );

      await expect(invokeHandler('task:duplicate', {}, source.id)).rejects.toThrow('disk full');

      expect(mocks.crdtManager.unloadNote).toHaveBeenCalledWith('source-task-id');
    });

    it('loads CRDT for new task with isTask=true', async () => {
      const source = makeSourceTask();
      const prepared = makePrepared();
      setupMocks(source, prepared);

      await invokeHandler('task:duplicate', {}, source.id);

      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith('new-task-id', 'test-sd', true);
    });

    it('calls initializeNote on the new CRDT with correct task metadata', async () => {
      const source = makeSourceTask();
      const prepared = makePrepared();
      const { mockNoteDoc } = setupMocks(source, prepared);

      await invokeHandler('task:duplicate', {}, source.id);

      expect(mockNoteDoc.initializeNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'new-task-id',
          isTask: true,
          title: 'Copy of My Task',
          projectId: 'test-project',
          stateId: 'in-progress',
          deleted: false,
          pinned: false,
        })
      );
    });

    it('unloads CRDT after initialization', async () => {
      const source = makeSourceTask();
      const prepared = makePrepared();
      setupMocks(source, prepared);

      await invokeHandler('task:duplicate', {}, source.id);

      expect(mocks.crdtManager.unloadNote).toHaveBeenCalledWith('new-task-id');
    });
  });

  describe('SQL record creation', () => {
    it('calls insertPreparedTask with the prepared data', async () => {
      const source = makeSourceTask();
      const prepared = makePrepared();
      setupMocks(source, prepared);

      await invokeHandler('task:duplicate', {}, source.id);

      const taskRepo = mocks.database.getTaskRepository();
      expect(taskRepo.insertPreparedTask).toHaveBeenCalledWith(prepared);
    });

    it('returns the newly created TaskCache', async () => {
      const source = makeSourceTask();
      const prepared = makePrepared();
      const { newTask } = setupMocks(source, prepared);

      const result = await invokeHandler('task:duplicate', {}, source.id);

      expect(result).toEqual(newTask);
    });
  });

  describe('broadcasts', () => {
    it('broadcasts task.created after duplication', async () => {
      const source = makeSourceTask();
      const prepared = makePrepared();
      const { newTask } = setupMocks(source, prepared);

      await invokeHandler('task:duplicate', {}, source.id);

      expect(mocks.broadcastToAll).toHaveBeenCalledWith(
        'task.created',
        expect.objectContaining({
          task: newTask,
          projectId: 'test-project',
        })
      );
    });

    it('broadcasts parent task update when task has a parent', async () => {
      const parentTask = makeSourceTask({ id: 'parent-task-id', title: 'Parent' });
      const source = makeSourceTask({ parentTaskId: 'parent-task-id' });
      const prepared = makePrepared({ parentTaskId: 'parent-task-id' });

      const newTask = makeNewTask(prepared);
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.initializeNote = jest.fn();

      mocks.database.getStorageDir.mockResolvedValue({
        id: 'test-sd',
        path: '/mock/sd/path',
        name: 'Test SD',
      });

      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockImplementation((id: string) => {
          if (id === source.id) return Promise.resolve(source);
          if (id === 'parent-task-id') return Promise.resolve(parentTask);
          if (id === prepared.id) return Promise.resolve(newTask);
          return Promise.resolve(null);
        }),
        prepareTaskCreation: jest.fn().mockResolvedValue(prepared),
        insertPreparedTask: jest.fn().mockResolvedValue(newTask),
        listTasks: jest.fn().mockResolvedValue([]),
      } as any);

      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      mocks.crdtManager.loadNote.mockImplementation(() => Promise.resolve(new Y.Doc()));
      mocks.crdtManager.unloadNote.mockResolvedValue(undefined);

      await invokeHandler('task:duplicate', {}, source.id);

      expect(mocks.broadcastToAll).toHaveBeenCalledWith(
        'task:updated',
        expect.objectContaining({ task: parentTask })
      );
    });
  });

  describe('error cases', () => {
    it('throws if source task is not found', async () => {
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      } as any);

      await expect(invokeHandler('task:duplicate', {}, 'nonexistent-task-id')).rejects.toThrow(
        'not found'
      );
    });
  });
});
