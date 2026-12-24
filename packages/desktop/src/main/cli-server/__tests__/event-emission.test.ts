/**
 * @jest-environment node
 *
 * Tests verifying that CLI mutation handlers emit structured NotecoveEvents
 * through the EventBus (not direct broadcastToAll calls).
 *
 * Each test:
 * 1. Mocks ctx.eventBus.emit
 * 2. Performs a mutation via the CLI server
 * 3. Asserts that eventBus.emit was called with the expected event type
 *
 * These tests are RED until Phase 4 replaces broadcastToAll with eventBus.emit.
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

import * as Y from 'yjs';
import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { NotecoveEvent } from '../../events/event-types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

const TASK_ID = '00000000-0000-4000-a000-000000000001';
const PROJECT_ID = 'project-1';
const SD_ID = 'sd-1';

const makeTask = (overrides = {}) => ({
  id: TASK_ID,
  title: 'Test Task',
  sdId: SD_ID,
  folderId: 'folder-1',
  projectId: PROJECT_ID,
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
    getDocument: jest.fn().mockReturnValue(new Y.Doc()),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  const task = makeTask();
  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(task),
    prepareTaskCreation: jest.fn().mockResolvedValue({
      ...task,
      contentText: '',
      contentPreview: '',
    }),
    insertPreparedTask: jest.fn().mockResolvedValue(task),
    updateTask: jest.fn().mockResolvedValue(task),
    deleteTask: jest.fn().mockResolvedValue(undefined),
    addBlockingTask: jest.fn().mockResolvedValue(undefined),
    removeBlockingTask: jest.fn().mockResolvedValue(undefined),
    addDiscoveredFrom: jest.fn().mockResolvedValue(undefined),
  };

  const project = {
    id: PROJECT_ID,
    sdId: SD_ID,
    slugPrefix: 'TEST',
    name: 'Test Project',
    deleted: false,
    archived: false,
    created: 1000,
    modified: 1000,
  };

  const projectRepo = {
    getProject: jest.fn().mockResolvedValue(project),
    getProjects: jest.fn().mockResolvedValue([project]),
    listProjects: jest.fn().mockResolvedValue([project]),
    getStates: jest.fn().mockResolvedValue([]),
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
    getStorageDir: jest.fn().mockResolvedValue({ id: SD_ID, name: 'SD 1', path: '/tmp/sd-1' }),
  };

  const emitMock = jest.fn();

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
    eventBus: {
      on: jest.fn(),
      emit: emitMock,
    },
  } as unknown as HandlerContext;

  return { ctx, taskRepo, projectRepo, crdtManager, emitMock };
}

/** Extract all event types that were emitted */
function emittedTypes(emitMock: jest.Mock): string[] {
  return emitMock.mock.calls.map((args: [NotecoveEvent]) => args[0].type);
}

describe('CLI event emission', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`event-emit-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  describe('task mutations', () => {
    it('emits task.created when a task is created', async () => {
      const { ctx, emitMock } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/tasks',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'New task',
          projectSlugPrefix: 'TEST',
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(emittedTypes(emitMock)).toContain('task.created');
    });

    it('emits task.modified when a task is updated', async () => {
      const { ctx, emitMock } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Updated title' }),
      });

      expect(res.statusCode).toBe(200);
      expect(emittedTypes(emitMock)).toContain('task.modified');
    });

    it('emits task.deleted when a task is deleted', async () => {
      const { ctx, emitMock } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'DELETE',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      expect(emittedTypes(emitMock)).toContain('task.deleted');
    });

    it('emits task.modified when task state is changed', async () => {
      const { ctx, emitMock } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: `/cli/tasks/${TASK_ID}`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ state: 'done' }),
      });

      expect(res.statusCode).toBe(200);
      expect(emittedTypes(emitMock)).toContain('task.modified');
    });
  });
});
