/**
 * @jest-environment node
 *
 * Tests for POST /cli/tasks/:taskId/move-to-project endpoint.
 *
 * Verifies:
 * - Task is moved to target project via taskRepo.moveTaskToProject
 * - CRDT is updated (preserving parentTaskId) before SQL (via withTaskCrdt)
 * - Both source and target project scope is checked
 * - Correct broadcast events are emitted
 * - Error cases: task not found, target project not found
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

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

// A valid EntityId so formatTaskForCLI doesn't throw in normalizeUuid
const TASK_ID = '00000000-0000-4000-a000-000000000001';
const SOURCE_PROJECT_ID = 'project-source-001';
const TARGET_PROJECT_ID = 'project-target-001';
const TARGET_PROJECT_SLUG = 'TGT';
const PARENT_TASK_ID = '00000000-0000-4000-a000-000000000002';

const makeTask = (overrides = {}) => ({
  id: TASK_ID,
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: 'folder-source',
  projectId: SOURCE_PROJECT_ID,
  projectSlugPrefix: 'SRC',
  stateId: 'state-todo',
  stateName: 'To Do',
  priority: 3,
  typeId: null,
  typeNames: [],
  parentTaskId: PARENT_TASK_ID,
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

const makeMovedTask = (overrides = {}) =>
  makeTask({
    projectId: TARGET_PROJECT_ID,
    projectSlugPrefix: TARGET_PROJECT_SLUG,
    stateId: 'state-tgt-todo',
    stateName: 'To Do',
    folderId: 'folder-source', // folder preserved
    parentTaskId: PARENT_TASK_ID, // parent preserved
    ...overrides,
  });

function buildMockContext() {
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
    getDocument: jest.fn(),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  const movedTask = makeMovedTask();
  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(makeTask()),
    updateTask: jest.fn(),
    deleteTask: jest.fn(),
    addBlockingTask: jest.fn(),
    removeBlockingTask: jest.fn(),
    addDiscoveredFrom: jest.fn(),
    moveTaskToProject: jest.fn().mockResolvedValue({ task: movedTask, affectedChildIds: [] }),
  };

  const projectList = [
    {
      id: SOURCE_PROJECT_ID,
      slugPrefix: 'SRC',
      name: 'Source Project',
      defaultFolderId: 'folder-source',
      sdId: 'sd-1', // same SD as task
    },
    {
      id: TARGET_PROJECT_ID,
      slugPrefix: TARGET_PROJECT_SLUG,
      name: 'Target Project',
      defaultFolderId: 'folder-target',
      sdId: 'sd-1', // same SD — these tests are for same-SD moves
    },
  ];

  const projectRepo = {
    getStates: jest.fn().mockResolvedValue([]),
    getTypes: jest.fn().mockResolvedValue([]),
    listProjects: jest.fn().mockResolvedValue(projectList),
    getTaskIdsForProject: jest.fn().mockResolvedValue([]),
    getActiveTaskIdsForProject: jest.fn().mockResolvedValue([]),
  };

  const database = {
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getProjectRepository: jest.fn().mockReturnValue(projectRepo),
    getAdapter: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(undefined) }),
  };

  const broadcastToAll = jest.fn();

  const ctx = {
    database,
    crdtManager,
    broadcastToAll,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, mocks: { taskRepo, noteDoc, crdtManager, broadcastToAll, projectRepo } };
}

describe('POST /cli/tasks/:taskId/move-to-project', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`move-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns 200 and calls moveTaskToProject with correct args', async () => {
    const { ctx, mocks } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/move-to-project`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ targetProjectSlugPrefix: TARGET_PROJECT_SLUG }),
    });

    expect(res.statusCode).toBe(200);
    expect(mocks.taskRepo.moveTaskToProject).toHaveBeenCalledWith(
      TASK_ID,
      TARGET_PROJECT_ID,
      {},
      { preserveParent: true, preserveFolder: true }
    );
  });

  it('passes moveToDefaultFolder=true when flag is set', async () => {
    const { ctx, mocks } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/move-to-project`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        targetProjectSlugPrefix: TARGET_PROJECT_SLUG,
        moveToDefaultFolder: true,
      }),
    });

    expect(res.statusCode).toBe(200);
    expect(mocks.taskRepo.moveTaskToProject).toHaveBeenCalledWith(
      TASK_ID,
      TARGET_PROJECT_ID,
      {},
      { preserveParent: true, preserveFolder: false }
    );
  });

  it('calls crdtManager.loadNote to update CRDT after moveTaskToProject', async () => {
    // For project moves, we need the mapped state/type from moveTaskToProject before
    // writing CRDT metadata. This means SQL-first, CRDT-second — same as the IPC handler.
    const { ctx, mocks } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/move-to-project`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ targetProjectSlugPrefix: TARGET_PROJECT_SLUG }),
    });

    expect(res.statusCode).toBe(200);
    expect(mocks.crdtManager.loadNote).toHaveBeenCalled();
    expect(mocks.crdtManager.unloadNote).toHaveBeenCalled();
    expect(mocks.taskRepo.moveTaskToProject).toHaveBeenCalled();
  });

  it('updates CRDT metadata without setting parentTaskId to null', async () => {
    const { ctx, mocks } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/move-to-project`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ targetProjectSlugPrefix: TARGET_PROJECT_SLUG }),
    });

    expect(res.statusCode).toBe(200);
    expect(mocks.noteDoc.updateMetadata).toHaveBeenCalled();
    const metadataArg = mocks.noteDoc.updateMetadata.mock.calls[0][0];
    expect(metadataArg).toHaveProperty('projectId', TARGET_PROJECT_ID);
    // Must NOT set parentTaskId (leave it unchanged in CRDT)
    expect(metadataArg).not.toHaveProperty('parentTaskId');
    // Must clear project-specific ordering
    expect(metadataArg).toHaveProperty('boardPositions', null);
    expect(metadataArg).toHaveProperty('listPosition', null);
    expect(metadataArg).toHaveProperty('folderListPosition', null);
  });

  it('broadcasts task:movedToProject and task:updated events (not task.modified)', async () => {
    const { ctx, mocks } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/move-to-project`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ targetProjectSlugPrefix: TARGET_PROJECT_SLUG }),
    });

    expect(res.statusCode).toBe(200);
    const broadcastCalls = mocks.broadcastToAll.mock.calls.map((c: unknown[]) => c[0]);
    expect(broadcastCalls).toContain('task:updated');
    expect(broadcastCalls).toContain('task:movedToProject');
  });

  it('returns 404 when task not found', async () => {
    const { ctx, mocks } = buildMockContext();
    mocks.taskRepo.getTask.mockResolvedValue(null);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/move-to-project`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ targetProjectSlugPrefix: TARGET_PROJECT_SLUG }),
    });

    expect(res.statusCode).toBe(404);
  });

  it('returns 404 when target project slug not found', async () => {
    const { ctx, mocks } = buildMockContext();
    mocks.projectRepo.listProjects.mockResolvedValue([
      { id: SOURCE_PROJECT_ID, slugPrefix: 'SRC', name: 'Source Project' },
    ]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/move-to-project`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ targetProjectSlugPrefix: 'NOPE' }),
    });

    expect(res.statusCode).toBe(404);
  });

  it('returns 400 when targetProjectSlugPrefix is missing', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/move-to-project`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });

    expect(res.statusCode).toBe(400);
  });

  it('returned task JSON includes new projectSlugPrefix', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/move-to-project`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ targetProjectSlugPrefix: TARGET_PROJECT_SLUG }),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.projectSlugPrefix).toBe(TARGET_PROJECT_SLUG);
  });

  it('resolves stateId against target project and passes as override', async () => {
    const { ctx, mocks } = buildMockContext();
    mocks.projectRepo.getStates.mockResolvedValue([{ id: 'tgt-state-doing', name: 'Doing' }]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/move-to-project`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ targetProjectSlugPrefix: TARGET_PROJECT_SLUG, stateId: 'Doing' }),
    });

    expect(res.statusCode).toBe(200);
    expect(mocks.taskRepo.moveTaskToProject).toHaveBeenCalledWith(
      TASK_ID,
      TARGET_PROJECT_ID,
      { stateId: 'tgt-state-doing' },
      { preserveParent: true, preserveFolder: true }
    );
  });

  it('resolves typeId against target project and passes as override', async () => {
    const { ctx, mocks } = buildMockContext();
    mocks.projectRepo.getTypes.mockResolvedValue([{ id: 'tgt-type-bug', name: 'Bug' }]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/move-to-project`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ targetProjectSlugPrefix: TARGET_PROJECT_SLUG, typeId: 'Bug' }),
    });

    expect(res.statusCode).toBe(200);
    expect(mocks.taskRepo.moveTaskToProject).toHaveBeenCalledWith(
      TASK_ID,
      TARGET_PROJECT_ID,
      { typeId: 'tgt-type-bug' },
      { preserveParent: true, preserveFolder: true }
    );
  });

  it('returns a rich error naming valid states when stateId does not resolve against target project states, instead of silently passing it through', async () => {
    const { ctx, mocks } = buildMockContext();
    mocks.projectRepo.getStates.mockResolvedValue([
      { id: 'tgt-state-todo', name: 'To Do' },
      { id: 'tgt-state-doing', name: 'Doing' },
    ]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/move-to-project`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ targetProjectSlugPrefix: TARGET_PROJECT_SLUG, stateId: 'SomeState' }),
    });

    expect(res.statusCode).not.toBe(200);
    const body = JSON.parse(res.body);
    expect(body.error).toContain('SomeState');
    expect(body.error).toContain('To Do');
    expect(body.error).toContain('Doing');
    expect(mocks.taskRepo.moveTaskToProject).not.toHaveBeenCalled();
  });
});
