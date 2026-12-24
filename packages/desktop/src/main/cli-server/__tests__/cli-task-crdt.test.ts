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

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

// Mock SyncDirectoryStructure to avoid real filesystem operations in tests
jest.mock('@notecove/shared', () => ({
  ...jest.requireActual('@notecove/shared'),
  SyncDirectoryStructure: jest.fn().mockImplementation(() => ({
    initializeNote: jest.fn().mockResolvedValue(undefined),
    initializeTask: jest.fn().mockResolvedValue(undefined),
  })),
}));

import * as Y from 'yjs';
import { createCLIServer, setCLIServerContext } from '../cli-server';
import {
  extractTextFromFragment,
  markdownToProsemirror,
  prosemirrorJsonToYXmlFragment,
} from '@notecove/shared';
import { syncNoteIndexes } from '../../sync-note-indexes.js';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

// A valid EntityId so formatTaskForCLI doesn't throw in normalizeUuid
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
  parentTaskId: null,
  position: null,
  listPosition: 'a0',
  folderListPosition: null,

  assigneeId: null,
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
      getDocument: jest.Mock;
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
    getDocument: jest.fn().mockReturnValue(new Y.Doc()),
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
      listProjects: jest.fn().mockResolvedValue([]),
      // Includes the state IDs tests pass in (e.g. 'state-done') so the
      // resolver can resolve them by exact-ID match, same as real usage.
      getStates: jest.fn().mockResolvedValue([
        { id: 'state-todo', name: 'To Do' },
        { id: 'state-doing', name: 'Doing' },
        { id: 'state-done', name: 'Done' },
      ]),
      getTypes: jest.fn().mockResolvedValue([]),
      getTaskIdsForProject: jest.fn().mockResolvedValue([]),
      getActiveTaskIdsForProject: jest.fn().mockResolvedValue([]),
    }),
    getStorageDir: jest.fn().mockResolvedValue({ id: 'sd-1', name: 'SD 1', path: '/tmp/sd-1' }),
    getAdapter: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(undefined) }),
    getNotificationRuleRepository: jest
      .fn()
      .mockReturnValue({ listByProject: jest.fn().mockResolvedValue([]) }),
  };

  const broadcastToAll = jest.fn();

  const ctx = {
    database,
    crdtManager,
    broadcastToAll,
    // isLiveDocStale() fails closed on a read error (gh#92); give it a disk
    // read that succeeds with no state so staleness checks don't interfere.
    storageManager: { readDiskState: jest.fn().mockResolvedValue(new Y.Doc()) },
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return {
    ctx,
    mocks: { taskRepo, noteDoc, crdtManager, broadcastToAll },
  };
}

describe('CLI task CRDT invariant', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`crdt-${Date.now()}`);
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

    it('returns a rich error naming valid states when stateId does not resolve, instead of silently passing it through', async () => {
      const { ctx, mocks } = buildMockContext();
      (
        (ctx.database as any).getProjectRepository() as { getStates: jest.Mock }
      ).getStates.mockResolvedValue([
        { id: 'state-todo', name: 'To Do' },
        { id: 'state-doing', name: 'Doing' },
        { id: 'state-done', name: 'Done' },
      ]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ stateId: 'Bogus' }),
      });

      expect(res.statusCode).not.toBe(200);
      const body = JSON.parse(res.body);
      expect(body.error).toContain('Bogus');
      expect(body.error).toContain('To Do');
      expect(body.error).toContain('Doing');
      expect(body.error).toContain('Done');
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

describe('PUT /cli/tasks/:taskId/content — tag index sync', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`crdt-content-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
    (syncNoteIndexes as jest.Mock).mockClear();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('calls syncNoteIndexes with extracted text when content contains a #tag', async () => {
    const { ctx, mocks } = buildMockContext();
    const doc = new Y.Doc();
    mocks.crdtManager.getDocument.mockReturnValue(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PUT',
      url: `/cli/tasks/${TASK_ID}/content`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Task body with #work tag', format: 'text' }),
    });

    expect(res.statusCode).toBe(200);
    expect(syncNoteIndexes).toHaveBeenCalledWith(
      expect.anything(),
      TASK_ID,
      expect.stringContaining('#work')
    );
  });

  it('calls syncNoteIndexes even when content has no tags', async () => {
    const { ctx, mocks } = buildMockContext();
    const doc = new Y.Doc();
    mocks.crdtManager.getDocument.mockReturnValue(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PUT',
      url: `/cli/tasks/${TASK_ID}/content`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Task body without any tags', format: 'text' }),
    });

    expect(res.statusCode).toBe(200);
    expect(syncNoteIndexes).toHaveBeenCalledWith(expect.anything(), TASK_ID, expect.any(String));
  });

  it('still returns 200 when syncNoteIndexes throws', async () => {
    const { ctx, mocks } = buildMockContext();
    const doc = new Y.Doc();
    mocks.crdtManager.getDocument.mockReturnValue(doc);
    (syncNoteIndexes as jest.Mock).mockRejectedValueOnce(new Error('db failure'));
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PUT',
      url: `/cli/tasks/${TASK_ID}/content`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Task body with #tag', format: 'text' }),
    });

    expect(res.statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Helpers for task-create and content-update SQL cache tests
// ---------------------------------------------------------------------------

const PROJECT_ID = '00000000-0000-4000-a000-000000000002';
const TASK_ID_NEW = '00000000-0000-4000-a000-000000000003';

function buildCreateMockContext() {
  const execMock = jest.fn().mockResolvedValue(undefined);
  const doc = new Y.Doc();

  const noteDoc = {
    hasMetadata: jest.fn().mockReturnValue(false),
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
    getDocument: jest.fn().mockReturnValue(doc),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  const createdTask = makeTask({ id: TASK_ID_NEW, projectId: PROJECT_ID });
  const preparedTask = {
    id: TASK_ID_NEW,
    sdId: 'sd-1',
    folderId: 'folder-1',
    stateId: 'state-todo',
    priority: 3,
    title: 'My Task',
    projectId: PROJECT_ID,
    typeId: null,
    parentTaskId: null,
    assigneeId: null,
    content: undefined as string | undefined,
    contentPreview: '',
    contentText: '',
    listPosition: 'a0',
    created: 1000,
    modified: 1000,
  };
  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(createdTask),
    prepareTaskCreation: jest.fn().mockImplementation(async (input: { content?: string }) => ({
      ...preparedTask,
      content: input.content,
      contentText: input.content ?? '',
      contentPreview: input.content ? input.content.substring(0, 200) : '',
    })),
    insertPreparedTask: jest.fn().mockResolvedValue(createdTask),
    updateTask: jest.fn().mockResolvedValue(createdTask),
    deleteTask: jest.fn().mockResolvedValue(undefined),
    addBlockingTask: jest.fn().mockResolvedValue(undefined),
    removeBlockingTask: jest.fn().mockResolvedValue(undefined),
    addDiscoveredFrom: jest.fn().mockResolvedValue(undefined),
    listTasks: jest.fn().mockResolvedValue([]),
  };

  const projectRepo = {
    listProjects: jest
      .fn()
      .mockResolvedValue([{ id: PROJECT_ID, slugPrefix: 'TEST', sdId: 'sd-1' }]),
    getProject: jest.fn().mockResolvedValue({ id: PROJECT_ID, slugPrefix: 'TEST', sdId: 'sd-1' }),
    getStates: jest.fn().mockResolvedValue([]),
    getTypes: jest.fn().mockResolvedValue([]),
    getTaskIdsForProject: jest.fn().mockResolvedValue([]),
    getActiveTaskIdsForProject: jest.fn().mockResolvedValue([]),
  };

  const database = {
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getProjectRepository: jest.fn().mockReturnValue(projectRepo),
    getStorageDir: jest.fn().mockResolvedValue({ id: 'sd-1', name: 'SD 1', path: '/tmp/sd-1' }),
    getAdapter: jest.fn().mockReturnValue({ exec: execMock, all: jest.fn().mockResolvedValue([]) }),
    getNotificationRuleRepository: jest
      .fn()
      .mockReturnValue({ listByProject: jest.fn().mockResolvedValue([]) }),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    storageManager: { readDiskState: jest.fn().mockResolvedValue(new Y.Doc()) },
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, execMock, doc };
}

describe('POST /cli/tasks — SQL cache update', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`task-create-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
    (syncNoteIndexes as jest.Mock).mockClear();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('passes content_text to insertPreparedTask when content is provided', async () => {
    const { ctx } = buildCreateMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/tasks',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'My Task',
        projectSlugPrefix: 'TEST',
        content: 'Task body with #work tag',
        contentFormat: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(200);
    const taskRepo = (ctx.database as any).getTaskRepository();
    const insertCall = taskRepo.insertPreparedTask.mock.calls[0][0];
    // Content was extracted from CRDT and stored in the prepared object for SQL insert
    expect(insertCall.contentText).toBeTruthy();
  });

  it('calls syncNoteIndexes when content is provided', async () => {
    const { ctx } = buildCreateMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/tasks',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'My Task',
        projectSlugPrefix: 'TEST',
        content: 'Task body with #work tag',
        contentFormat: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(200);
    expect(syncNoteIndexes).toHaveBeenCalledWith(
      expect.anything(),
      TASK_ID_NEW,
      expect.stringContaining('#work')
    );
  });

  it('does not call syncNoteIndexes when no content is provided', async () => {
    const { ctx } = buildCreateMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/tasks',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'My Task', projectSlugPrefix: 'TEST' }),
    });

    expect(res.statusCode).toBe(200);
    expect(syncNoteIndexes).not.toHaveBeenCalled();
  });

  it('returns a rich error naming valid states when stateId does not resolve on create, instead of silently passing it through', async () => {
    const { ctx } = buildCreateMockContext();
    const projectRepo = (ctx.database as any).getProjectRepository() as { getStates: jest.Mock };
    projectRepo.getStates.mockResolvedValue([
      { id: 'state-todo', name: 'To Do' },
      { id: 'state-doing', name: 'Doing' },
      { id: 'state-done', name: 'Done' },
    ]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/tasks',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'My Task', projectSlugPrefix: 'TEST', stateId: 'Bogus' }),
    });

    expect(res.statusCode).not.toBe(200);
    const body = JSON.parse(res.body);
    expect(body.error).toContain('Bogus');
    expect(body.error).toContain('To Do');
    expect(body.error).toContain('Doing');
    expect(body.error).toContain('Done');
    const taskRepo = (ctx.database as any).getTaskRepository();
    expect(taskRepo.insertPreparedTask).not.toHaveBeenCalled();
  });
});

describe('PUT /cli/tasks/:taskId/content — SQL cache update', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`content-sql-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
    (syncNoteIndexes as jest.Mock).mockClear();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('updates content_text and content_preview alongside modified in SQL', async () => {
    const { ctx, mocks } = buildMockContext();
    const doc = new Y.Doc();
    mocks.crdtManager.getDocument.mockReturnValue(doc);
    const execMock = jest.fn().mockResolvedValue(undefined);
    (
      ctx as unknown as { database: { getAdapter: () => { exec: jest.Mock } } }
    ).database.getAdapter = jest.fn().mockReturnValue({ exec: execMock });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PUT',
      url: `/cli/tasks/${TASK_ID}/content`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Updated content', format: 'text' }),
    });

    expect(res.statusCode).toBe(200);
    const sqlCalls = execMock.mock.calls.map((c: unknown[]) => c[0] as string);
    const contentUpdate = sqlCalls.find((sql) => sql.includes('content_text'));
    expect(contentUpdate).toBeDefined();
  });
});

describe('PUT /cli/tasks/:taskId/content — CRDT markdown format', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`task-content-markdown-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('writes markdown content as structured CRDT elements, not raw markdown string', async () => {
    const { ctx, mocks } = buildMockContext();
    const doc = new Y.Doc();
    mocks.crdtManager.getDocument.mockReturnValue(doc);
    const execMock = jest.fn().mockResolvedValue(undefined);
    (
      ctx as unknown as { database: { getAdapter: () => { exec: jest.Mock } } }
    ).database.getAdapter = jest.fn().mockReturnValue({ exec: execMock });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PUT',
      url: `/cli/tasks/${TASK_ID}/content`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ content: '## A heading\n\n**bold text**', format: 'markdown' }),
    });

    expect(res.statusCode).toBe(200);

    const fragment = doc.getXmlFragment('content');
    const text = extractTextFromFragment(fragment);

    // Text content should be extracted without markdown syntax
    expect(text).toContain('A heading');
    expect(text).toContain('bold text');

    // Must NOT contain raw markdown syntax — if it does, the text case ran instead of markdown
    expect(text).not.toContain('## A heading');
    expect(text).not.toContain('**bold text**');

    // Must have a structured heading element (not a paragraph with raw ## text)
    let hasHeadingElement = false;
    for (let i = 0; i < fragment.length; i++) {
      const child = fragment.get(i);
      if (child instanceof Y.XmlElement && child.nodeName === 'heading') {
        hasHeadingElement = true;
        break;
      }
    }
    expect(hasHeadingElement).toBe(true);
  });

  it('replaces existing plain-text content with structured markdown when updating an existing task', async () => {
    const { ctx, mocks } = buildMockContext();
    const doc = new Y.Doc();

    // Seed doc with existing plain-text content (simulates an existing task)
    const existingContent = markdownToProsemirror('Old plain text content');
    prosemirrorJsonToYXmlFragment(existingContent, doc.getXmlFragment('content'));

    mocks.crdtManager.getDocument.mockReturnValue(doc);
    const execMock = jest.fn().mockResolvedValue(undefined);
    (
      ctx as unknown as { database: { getAdapter: () => { exec: jest.Mock } } }
    ).database.getAdapter = jest.fn().mockReturnValue({ exec: execMock });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PUT',
      url: `/cli/tasks/${TASK_ID}/content`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ content: '## New heading\n\nNew body', format: 'markdown' }),
    });

    expect(res.statusCode).toBe(200);

    const fragment = doc.getXmlFragment('content');
    const text = extractTextFromFragment(fragment);

    // Old content must be gone
    expect(text).not.toContain('Old plain text content');

    // New content must be present
    expect(text).toContain('New heading');
    expect(text).toContain('New body');

    // Must NOT contain raw markdown syntax
    expect(text).not.toContain('## New heading');

    // Must have a heading element
    let hasHeadingElement = false;
    for (let i = 0; i < fragment.length; i++) {
      const child = fragment.get(i);
      if (child instanceof Y.XmlElement && child.nodeName === 'heading') {
        hasHeadingElement = true;
        break;
      }
    }
    expect(hasHeadingElement).toBe(true);
  });
});

describe('GET /cli/tasks/:taskId — CRDT loading behaviour', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`get-crdt-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('does NOT call crdtManager.loadNote when ?includeContent is absent', async () => {
    const { ctx, mocks } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(mocks.crdtManager.loadNote).not.toHaveBeenCalled();
  });

  it('calls crdtManager.loadNote when ?includeContent=true', async () => {
    const { ctx, mocks } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}?includeContent=true`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(mocks.crdtManager.loadNote).toHaveBeenCalled();
  });
});
