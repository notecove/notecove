/**
 * @jest-environment node
 *
 * Tests verifying CLI task mutation endpoints write to CRDT before SQL.
 *
 * These tests ensure that CLI task mutations replicate to iOS and other
 * instances via CRDT logs. The invariant: CRDT is the source of truth,
 * SQL is a write-through cache. CLI handlers must maintain this invariant.
 *
 * Must use node environment (not jsdom) because light-my-request uses setImmediate.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';

const AUTH_HEADER = 'Bearer test-secret';

// A valid UUID so formatTaskForCLI doesn't throw in normalizeUuid
const TASK_ID = '00000000-0000-4000-a000-000000000001';

// Minimal TaskCache for tests
const makeTask = (overrides = {}) => ({
  id: TASK_ID,
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: 'folder-1',
  projectId: 'project-1',
  projectSlugPrefix: 'TEST',
  stateId: 'state-todo',
  priority: 3,
  typeId: null,
  color: null,
  parentTaskId: null,
  position: null,
  listPosition: 'a0',
  folderListPosition: null,
  deleted: false,
  pinned: false,
  created: 1000,
  modified: 1000,
  contentPreview: '',
  ...overrides,
});

function buildMockContext(): {
  ctx: HandlerContext;
  mocks: {
    taskRepo: {
      getTask: jest.Mock;
      updateTask: jest.Mock;
      deleteTask: jest.Mock;
      addBlockingTask: jest.Mock;
      removeBlockingTask: jest.Mock;
      addDiscoveredFrom: jest.Mock;
    };
    noteDoc: {
      hasMetadata: jest.Mock;
      initializeNote: jest.Mock;
      updateMetadata: jest.Mock;
      markDeleted: jest.Mock;
      addBlocker: jest.Mock;
      removeBlocker: jest.Mock;
      addDiscoveredFrom: jest.Mock;
    };
    crdtManager: {
      loadNote: jest.Mock;
      getNoteDoc: jest.Mock;
      unloadNote: jest.Mock;
    };
    broadcastToAll: jest.Mock;
  };
} {
  const noteDoc = {
    hasMetadata: jest.fn().mockReturnValue(true),
    initializeNote: jest.fn(),
    updateMetadata: jest.fn(),
    markDeleted: jest.fn(),
    addBlocker: jest.fn(),
    removeBlocker: jest.fn(),
    addDiscoveredFrom: jest.fn(),
  };

  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue(noteDoc),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  const task = makeTask();
  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(task),
    updateTask: jest.fn().mockResolvedValue(task),
    deleteTask: jest.fn().mockResolvedValue(undefined),
    addBlockingTask: jest.fn().mockResolvedValue(undefined),
    removeBlockingTask: jest.fn().mockResolvedValue(undefined),
    addDiscoveredFrom: jest.fn().mockResolvedValue(undefined),
  };

  const database = {
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getProjectRepository: jest.fn().mockReturnValue({
      getStates: jest.fn().mockResolvedValue([]),
      getTypes: jest.fn().mockResolvedValue([]),
    }),
  };

  const broadcastToAll = jest.fn();

  const ctx = {
    database,
    crdtManager,
    broadcastToAll,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, mocks: { taskRepo, noteDoc, crdtManager, broadcastToAll } };
}

describe('CLI task CRDT invariant', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = `/tmp/test-crdt-${Date.now()}.sock`;
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('sanity: health check returns 200', async () => {
    const res = await server.inject({ method: 'GET', url: '/cli/health' });
    expect(res.statusCode).toBe(200);
  });

  describe('PATCH /cli/tasks/:taskId — metadata update', () => {
    it('calls crdtManager.loadNote before taskRepo.updateTask', async () => {
      const { ctx, mocks } = buildMockContext();
      setCLIServerContext(ctx);

      const callOrder: string[] = [];
      mocks.crdtManager.loadNote.mockImplementation(async () => {
        callOrder.push('loadNote');
      });
      mocks.taskRepo.updateTask.mockImplementation(async () => {
        callOrder.push('updateTask');
        return makeTask({ stateId: 'state-done' });
      });

      const res = await server.inject({
        method: 'PATCH',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ stateId: 'state-done' }),
      });

      expect(res.statusCode).toBe(200);
      expect(mocks.crdtManager.loadNote).toHaveBeenCalled();
      expect(callOrder.indexOf('loadNote')).toBeLessThan(callOrder.indexOf('updateTask'));
    });

    it('calls noteDoc.updateMetadata before taskRepo.updateTask', async () => {
      const { ctx, mocks } = buildMockContext();
      setCLIServerContext(ctx);

      const callOrder: string[] = [];
      mocks.noteDoc.updateMetadata.mockImplementation(() => {
        callOrder.push('updateMetadata');
      });
      mocks.taskRepo.updateTask.mockImplementation(async () => {
        callOrder.push('updateTask');
        return makeTask();
      });

      const res = await server.inject({
        method: 'PATCH',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ stateId: 'state-done' }),
      });

      expect(res.statusCode).toBe(200);
      expect(mocks.noteDoc.updateMetadata).toHaveBeenCalled();
      expect(callOrder.indexOf('updateMetadata')).toBeLessThan(callOrder.indexOf('updateTask'));
    });

    it('calls crdtManager.unloadNote before taskRepo.updateTask', async () => {
      const { ctx, mocks } = buildMockContext();
      setCLIServerContext(ctx);

      const callOrder: string[] = [];
      mocks.crdtManager.unloadNote.mockImplementation(async () => {
        callOrder.push('unloadNote');
      });
      mocks.taskRepo.updateTask.mockImplementation(async () => {
        callOrder.push('updateTask');
        return makeTask();
      });

      const res = await server.inject({
        method: 'PATCH',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ stateId: 'state-done' }),
      });

      expect(res.statusCode).toBe(200);
      expect(mocks.crdtManager.unloadNote).toHaveBeenCalled();
      expect(callOrder.indexOf('unloadNote')).toBeLessThan(callOrder.indexOf('updateTask'));
    });

    it('returns 500 and does NOT call taskRepo.updateTask when crdtManager.unloadNote fails', async () => {
      const { ctx, mocks } = buildMockContext();
      setCLIServerContext(ctx);

      mocks.crdtManager.unloadNote.mockRejectedValue(new Error('disk full'));

      const res = await server.inject({
        method: 'PATCH',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ stateId: 'state-done' }),
      });

      expect(res.statusCode).toBe(500);
      expect(mocks.taskRepo.updateTask).not.toHaveBeenCalled();
    });
  });

  describe('DELETE /cli/tasks/:taskId — task delete', () => {
    it('calls noteDoc.markDeleted() before taskRepo.deleteTask', async () => {
      const { ctx, mocks } = buildMockContext();
      setCLIServerContext(ctx);

      const callOrder: string[] = [];
      mocks.noteDoc.markDeleted.mockImplementation(() => {
        callOrder.push('markDeleted');
      });
      mocks.taskRepo.deleteTask.mockImplementation(async () => {
        callOrder.push('deleteTask');
      });

      const res = await server.inject({
        method: 'DELETE',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      expect(mocks.noteDoc.markDeleted).toHaveBeenCalled();
      expect(callOrder.indexOf('markDeleted')).toBeLessThan(callOrder.indexOf('deleteTask'));
    });

    it('calls crdtManager.loadNote and unloadNote for delete', async () => {
      const { ctx, mocks } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'DELETE',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(TASK_ID, 'sd-1', true);
      expect(mocks.crdtManager.unloadNote).toHaveBeenCalledWith(TASK_ID);
    });
  });

  describe('POST /cli/tasks/:taskId/blockers — add blocker', () => {
    it('calls noteDoc.addBlocker() before taskRepo.addBlockingTask', async () => {
      const { ctx, mocks } = buildMockContext();
      setCLIServerContext(ctx);

      const callOrder: string[] = [];
      mocks.noteDoc.addBlocker.mockImplementation(() => {
        callOrder.push('addBlocker');
      });
      mocks.taskRepo.addBlockingTask.mockImplementation(async () => {
        callOrder.push('addBlockingTask');
      });

      const res = await server.inject({
        method: 'POST',
        url: `/cli/tasks/${TASK_ID}/blockers`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ blockingTaskId: 'blocker-task-1' }),
      });

      expect(res.statusCode).toBe(200);
      expect(mocks.noteDoc.addBlocker).toHaveBeenCalled();
      expect(callOrder.indexOf('addBlocker')).toBeLessThan(callOrder.indexOf('addBlockingTask'));
    });
  });

  describe('DELETE /cli/tasks/:taskId/blockers/:blockerId — remove blocker', () => {
    it('calls noteDoc.removeBlocker() before taskRepo.removeBlockingTask', async () => {
      const { ctx, mocks } = buildMockContext();
      setCLIServerContext(ctx);

      const callOrder: string[] = [];
      mocks.noteDoc.removeBlocker.mockImplementation(() => {
        callOrder.push('removeBlocker');
      });
      mocks.taskRepo.removeBlockingTask.mockImplementation(async () => {
        callOrder.push('removeBlockingTask');
      });

      const res = await server.inject({
        method: 'DELETE',
        url: `/cli/tasks/${TASK_ID}/blockers/blocker-task-1`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      expect(mocks.noteDoc.removeBlocker).toHaveBeenCalled();
      expect(callOrder.indexOf('removeBlocker')).toBeLessThan(
        callOrder.indexOf('removeBlockingTask')
      );
    });
  });

  describe('POST /cli/tasks/:taskId/discovered-from — add discovered-from', () => {
    it('calls noteDoc.addDiscoveredFrom() before taskRepo.addDiscoveredFrom', async () => {
      const { ctx, mocks } = buildMockContext();
      setCLIServerContext(ctx);

      const callOrder: string[] = [];
      mocks.noteDoc.addDiscoveredFrom.mockImplementation(() => {
        callOrder.push('noteDoc.addDiscoveredFrom');
      });
      mocks.taskRepo.addDiscoveredFrom.mockImplementation(async () => {
        callOrder.push('repo.addDiscoveredFrom');
      });

      const res = await server.inject({
        method: 'POST',
        url: `/cli/tasks/${TASK_ID}/discovered-from`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ sourceTaskId: 'source-task-1' }),
      });

      expect(res.statusCode).toBe(200);
      expect(mocks.noteDoc.addDiscoveredFrom).toHaveBeenCalled();
      expect(callOrder.indexOf('noteDoc.addDiscoveredFrom')).toBeLessThan(
        callOrder.indexOf('repo.addDiscoveredFrom')
      );
    });
  });
});
