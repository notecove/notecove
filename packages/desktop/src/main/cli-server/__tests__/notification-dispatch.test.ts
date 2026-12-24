/**
 * @jest-environment node
 *
 * Integration test for Phase 4 notification wiring on the CLI path: a CLI-originated
 * task state change that matches an enabled NotificationRule should emit a
 * task.notification_matched event on the EventBus, via the real PATCH /cli/tasks/:taskId
 * route (not a direct unit call to the evaluator).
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
  typeIds: [],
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
  hasUncompletedBlockers: false,
  blockerCount: 0,
  isTerminal: false,
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  ...overrides,
});

function buildMockContext(rule: Record<string, unknown> | null) {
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
    updateTask: jest
      .fn()
      .mockImplementation((_id: string, updates: Record<string, unknown>) =>
        Promise.resolve({ ...task, ...updates })
      ),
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
    getStates: jest.fn().mockResolvedValue([
      { id: 'state-todo', name: 'Todo' },
      { id: 'state-done', name: 'Done' },
    ]),
    getTypes: jest.fn().mockResolvedValue([]),
  };

  const notificationRuleRepo = {
    listByProject: jest.fn().mockResolvedValue(rule ? [rule] : []),
  };

  const database = {
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getProjectRepository: jest.fn().mockReturnValue(projectRepo),
    getNotificationRuleRepository: jest.fn().mockReturnValue(notificationRuleRepo),
    getAdapter: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(undefined) }),
    getStorageDir: jest.fn().mockResolvedValue({ id: SD_ID, name: 'SD 1', path: '/tmp/sd-1' }),
  };

  const emitMock = jest.fn();

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
    profileId: 'profile-1',
    eventBus: {
      on: jest.fn(),
      emit: emitMock,
    },
  } as unknown as HandlerContext;

  return { ctx, emitMock };
}

function matchedEvents(emitMock: jest.Mock): NotecoveEvent[] {
  return emitMock.mock.calls
    .map((args: [NotecoveEvent]) => args[0])
    .filter((event) => event.type === 'task.notification_matched');
}

describe('CLI-originated notification dispatch', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`notification-dispatch-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('emits task.notification_matched when a CLI state change matches an enabled rule', async () => {
    const { ctx, emitMock } = buildMockContext({
      id: 'rule-1',
      projectId: PROJECT_ID,
      name: 'Moved to Done',
      fromFilterJson: null,
      toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
      notifyOnCatchup: false,
      enabled: true,
      broken: false,
      createdAt: 0,
      updatedAt: 0,
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/tasks/${TASK_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ stateId: 'state-done' }),
    });

    expect(res.statusCode).toBe(200);
    const matches = matchedEvents(emitMock);
    expect(matches).toHaveLength(1);
    expect(matches[0]?.payload).toMatchObject({ ruleId: 'rule-1' });
  });

  it('does NOT emit task.notification_matched when no rule is configured', async () => {
    const { ctx, emitMock } = buildMockContext(null);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/tasks/${TASK_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ stateId: 'state-done' }),
    });

    expect(res.statusCode).toBe(200);
    expect(matchedEvents(emitMock)).toHaveLength(0);
  });
});
