/**
 * @jest-environment node
 *
 * Tests verifying that CLI task mutation endpoints broadcast the correct legacy
 * IPC channels (task:updated, task:stateChanged, task:blockerAdded, etc.) alongside
 * the new dot-syntax task.modified events.
 *
 * Background: The event system migration introduced dot-syntax events (task.modified)
 * for the EventBus/SSE path, but the renderer preload still listens on legacy
 * colon-syntax channels (task:updated, task:stateChanged). CLI endpoints must
 * broadcast BOTH so the kanban board and task link chips update live without reload.
 *
 * Each test:
 * 1. Mocks broadcastToAll on the HandlerContext
 * 2. Performs a mutation via the CLI server
 * 3. Asserts the correct legacy IPC channels are broadcast
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('@notecove/shared', () => ({
  ...jest.requireActual('@notecove/shared'),
  SyncDirectoryStructure: jest.fn().mockImplementation(() => ({
    initializeNote: jest.fn().mockResolvedValue(undefined),
    initializeTask: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

const TASK_ID = '00000000-0000-4000-a000-000000000001';
const BLOCKER_ID = '00000000-0000-4000-a000-000000000002';
const SOURCE_ID = '00000000-0000-4000-a000-000000000003';
const PROJECT_ID = 'project-1';
const SD_ID = 'sd-1';
const TARGET_PROJECT_ID = 'project-target-001';
const TARGET_PROJECT_SLUG = 'TGT';

const makeTask = (overrides: Record<string, unknown> = {}) => ({
  id: TASK_ID,
  title: 'Test Task',
  sdId: SD_ID,
  folderId: 'folder-1',
  projectId: PROJECT_ID,
  projectSlugPrefix: 'TEST',
  stateId: 'state-todo',
  stateName: 'To Do',
  priority: 3,
  typeId: null,
  typeNames: [],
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

function buildMockContext(taskOverrides: Record<string, unknown> = {}) {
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

  const task = makeTask(taskOverrides);
  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(task),
    updateTask: jest.fn().mockResolvedValue(task),
    deleteTask: jest.fn().mockResolvedValue(undefined),
    addBlockingTask: jest.fn().mockResolvedValue(undefined),
    removeBlockingTask: jest.fn().mockResolvedValue(undefined),
    addDiscoveredFrom: jest.fn().mockResolvedValue(undefined),
    getBlockedByTasks: jest.fn().mockResolvedValue([]),
    moveTaskToProject: jest.fn().mockResolvedValue({
      task: makeTask({ projectId: TARGET_PROJECT_ID }),
      affectedChildIds: [],
    }),
  };

  const projectList = [
    {
      id: PROJECT_ID,
      slugPrefix: 'TEST',
      name: 'Test Project',
      sdId: SD_ID,
      defaultFolderId: 'folder-1',
    },
    {
      id: TARGET_PROJECT_ID,
      slugPrefix: TARGET_PROJECT_SLUG,
      name: 'Target',
      sdId: SD_ID,
      defaultFolderId: 'folder-t',
    },
  ];

  const projectRepo = {
    getProject: jest
      .fn()
      .mockImplementation((id: string) =>
        Promise.resolve(projectList.find((p) => p.id === id) ?? null)
      ),
    listProjects: jest.fn().mockResolvedValue(projectList),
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
  };

  const database = {
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getProjectRepository: jest.fn().mockReturnValue(projectRepo),
    getNotificationRuleRepository: jest
      .fn()
      .mockReturnValue({ listByProject: jest.fn().mockResolvedValue([]) }),
    getAdapter: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(undefined) }),
  };

  const broadcastToAll = jest.fn();

  const ctx = {
    database,
    crdtManager,
    broadcastToAll,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
    eventBus: { on: jest.fn(), emit: jest.fn() },
  } as unknown as HandlerContext;

  return { ctx, broadcastToAll, taskRepo };
}

function broadcastChannels(broadcastToAll: jest.Mock): string[] {
  return broadcastToAll.mock.calls.map((c: unknown[]) => c[0] as string);
}

describe('CLI task mutation IPC broadcast coverage', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`task-ipc-broadcast-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  describe('PATCH /cli/tasks/:taskId — state change', () => {
    it('broadcasts task:updated when task is updated', async () => {
      const { ctx, broadcastToAll } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'New Title' }),
      });

      expect(res.statusCode).toBe(200);
      expect(broadcastChannels(broadcastToAll)).toContain('task:updated');
    });

    it('broadcasts task:stateChanged when stateId changes', async () => {
      const { ctx, broadcastToAll } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ stateId: 'state-done' }),
      });

      expect(res.statusCode).toBe(200);
      expect(broadcastChannels(broadcastToAll)).toContain('task:updated');
      expect(broadcastChannels(broadcastToAll)).toContain('task:stateChanged');
    });

    it('does NOT broadcast task:stateChanged for non-state updates', async () => {
      const { ctx, broadcastToAll } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Just a title change' }),
      });

      expect(res.statusCode).toBe(200);
      expect(broadcastChannels(broadcastToAll)).toContain('task:updated');
      expect(broadcastChannels(broadcastToAll)).not.toContain('task:stateChanged');
    });
  });

  describe('POST /cli/tasks/:taskId/move-to-project', () => {
    it('broadcasts task:updated and task:movedToProject for a moved task', async () => {
      const { ctx, broadcastToAll } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/tasks/${TASK_ID}/move-to-project`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ targetProjectSlugPrefix: TARGET_PROJECT_SLUG }),
      });

      expect(res.statusCode).toBe(200);
      const channels = broadcastChannels(broadcastToAll);
      expect(channels).toContain('task:updated');
      expect(channels).toContain('task:movedToProject');
    });
  });

  describe('POST /cli/tasks/:taskId/blockers', () => {
    it('broadcasts task:blockerAdded and task:updated when blocker is added', async () => {
      const { ctx, broadcastToAll } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/tasks/${TASK_ID}/blockers`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ blockingTaskId: BLOCKER_ID }),
      });

      expect(res.statusCode).toBe(200);
      const channels = broadcastChannels(broadcastToAll);
      expect(channels).toContain('task:blockerAdded');
      expect(channels).toContain('task:updated');
    });
  });

  describe('DELETE /cli/tasks/:taskId/blockers/:blockerId', () => {
    it('broadcasts task:blockerRemoved and task:updated when blocker is removed', async () => {
      const { ctx, broadcastToAll } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'DELETE',
        url: `/cli/tasks/${TASK_ID}/blockers/${BLOCKER_ID}`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const channels = broadcastChannels(broadcastToAll);
      expect(channels).toContain('task:blockerRemoved');
      expect(channels).toContain('task:updated');
    });
  });

  describe('POST /cli/tasks/:taskId/discovered-from', () => {
    it('broadcasts task:discoveredFromAdded when a discovered-from link is added', async () => {
      const { ctx, broadcastToAll } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/tasks/${TASK_ID}/discovered-from`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ sourceTaskId: SOURCE_ID }),
      });

      expect(res.statusCode).toBe(200);
      expect(broadcastChannels(broadcastToAll)).toContain('task:discoveredFromAdded');
    });
  });
});
