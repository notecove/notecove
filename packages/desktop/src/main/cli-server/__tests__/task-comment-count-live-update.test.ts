/**
 * @jest-environment node
 *
 * Regression tests for GH#122 (CLI server origin): adding a comment thread to a
 * task via `POST /cli/tasks/:taskId/comments` must broadcast a fresh `task:updated`
 * so the Kanban/Task List comment-count badge live-updates. See
 * `task-comment-count-notify.ts` (the shared helper) and
 * `comment-handlers.ts` (the local-IPC origin wired in an earlier step).
 *
 * `POST /cli/notes/:noteId/comments` is note-only (it 404s if the id is a task —
 * see its "this is a task, use /cli/tasks" check), so it can never affect a task's
 * comment count and isn't wired to the helper.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

import { createCLIServer, setCLIServerContext } from '../cli-server.js';
import type { HandlerContext } from '../../ipc/handlers/types.js';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const TASK_ID = '00000000-0000-4000-a000-000000000099';

function makeTask(overrides = {}) {
  return {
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
    commentCount: 0,
    ...overrides,
  };
}

function buildMockContext() {
  const threadId = 'thread-count-test-001';
  let capturedThread: any = null;

  const noteDoc = {
    addCommentThread: jest.fn().mockImplementation((data: any) => {
      capturedThread = { ...data, id: threadId };
      return threadId;
    }),
    getCommentThread: jest.fn().mockImplementation(() => capturedThread),
    content: {},
    doc: {},
  };

  // getTask is called once up front (existence/authorization) and once by the
  // notify helper afterward (to fetch the fresh commentCount) — return a
  // higher count on the second call to simulate the live SQL subquery.
  const getTask = jest
    .fn()
    .mockResolvedValueOnce(makeTask({ commentCount: 0 }))
    .mockResolvedValue(makeTask({ commentCount: 1 }));

  const taskRepo = { getTask };

  const database = {
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getProjectRepository: jest.fn().mockReturnValue({
      listProjects: jest.fn().mockResolvedValue([]),
    }),
    getState: jest.fn().mockImplementation((key: string) => {
      if (key === 'username') return Promise.resolve('DB User');
      if (key === 'user_handle') return Promise.resolve('dbuser');
      return Promise.resolve(null);
    }),
    upsertCommentThread: jest.fn().mockResolvedValue(undefined),
  };

  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue(noteDoc),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, database, taskRepo };
}

describe('CLI server comment-count live update (GH#122)', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`task-comment-count-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  describe('POST /cli/tasks/:taskId/comments', () => {
    it('broadcasts task:updated with the fresh task after adding a thread', async () => {
      const { ctx, taskRepo } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/tasks/${TASK_ID}/comments`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        payload: { content: 'A comment' },
      });

      expect(res.statusCode).toBe(200);
      expect(taskRepo.getTask).toHaveBeenCalledTimes(2);
      expect(ctx.broadcastToAll).toHaveBeenCalledWith('task:updated', {
        task: expect.objectContaining({ id: TASK_ID, commentCount: 1 }),
      });
    });
  });
});
