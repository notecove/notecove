/**
 * @jest-environment node
 *
 * Verifies that a CLI task mutation is routed through `withTaskCrdt` with
 * `cliOriginated: true`, sourced from the `request.cliOriginated` flag the CLI server's
 * global auth `preHandler` hook sets on every authenticated request. This is the signal
 * Phase 4 (notification rule evaluation) will read to skip notifying on changes the user
 * made themselves in the UI, since IPC-handler mutations never pass this argument (see
 * `with-task-crdt-origin.test.ts`, which proves the IPC-shaped call defaults to false).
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

jest.mock('../../ipc/handlers/task-handlers', () => {
  const actual = jest.requireActual('../../ipc/handlers/task-handlers');
  return {
    ...actual,
    withTaskCrdt: jest.fn(actual.withTaskCrdt),
  };
});

import { createCLIServer, setCLIServerContext } from '../cli-server';
import { withTaskCrdt } from '../../ipc/handlers/task-handlers';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const TASK_ID = '00000000-0000-4000-a000-000000000001';
const PROJECT_ID = 'project-1';
const SD_ID = 'sd-1';

function buildMockContext() {
  const noteDoc = {
    hasMetadata: jest.fn().mockReturnValue(true),
    initializeNote: jest.fn(),
    updateMetadata: jest.fn(),
  };

  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue(noteDoc),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  const task = {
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
    contentText: '',
  };

  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(task),
    updateTask: jest.fn().mockResolvedValue(task),
    getBlockedByTasks: jest.fn().mockResolvedValue([]),
  };

  const projectRepo = {
    getProject: jest.fn().mockResolvedValue({
      id: PROJECT_ID,
      slugPrefix: 'TEST',
      name: 'Test Project',
      sdId: SD_ID,
      defaultFolderId: 'folder-1',
    }),
    listProjects: jest.fn().mockResolvedValue([]),
    getStates: jest.fn().mockResolvedValue([{ id: 'state-todo', name: 'To Do' }]),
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

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
    eventBus: { on: jest.fn(), emit: jest.fn() },
  } as unknown as HandlerContext;

  return ctx;
}

describe('CLI task mutation — cliOriginated tagging', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`cli-originated-tag-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
    setCLIServerContext(buildMockContext());
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('calls withTaskCrdt with cliOriginated: true for a CLI PATCH mutation', async () => {
    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/tasks/${TASK_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'New Title' }),
    });

    expect(res.statusCode).toBe(200);
    expect(withTaskCrdt).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: TASK_ID }),
      expect.any(Function),
      true
    );
  });
});
