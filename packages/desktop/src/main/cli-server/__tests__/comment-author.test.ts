/**
 * @jest-environment node
 *
 * Integration tests for comment author identity override.
 *
 * Verifies that when `authorName` is provided in the POST body, the comment
 * uses that name (and a derived handle) instead of the DB-state fallback.
 * When `authorName` is absent, the DB-state fallback is used as before.
 *
 * Covers all 4 endpoints:
 * - POST /cli/notes/:noteId/comments
 * - POST /cli/notes/:noteId/comments/:threadId/replies
 * - POST /cli/tasks/:taskId/comments
 * - POST /cli/tasks/:taskId/comments/:threadId/replies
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

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'test-note-author-001';
const TASK_ID = '00000000-0000-4000-a000-000000000099';
const THREAD_ID = 'thread-author-test-001';

function makeNote(overrides = {}) {
  return {
    id: NOTE_ID,
    title: 'Test Note',
    sdId: 'sd-1',
    folderId: 'folder-1',
    created: 1000,
    modified: 1000,
    deleted: false,
    pinned: false,
    contentPreview: '',
    contentText: '',
    ...overrides,
  };
}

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
    ...overrides,
  };
}

function buildMockContext(options: { forTask?: boolean } = {}) {
  const { forTask = false } = options;

  const threadId = THREAD_ID;
  const replyId = 'reply-author-001';

  // Track what was passed to addCommentThread/addReply so we can reflect it back
  // from getCommentThread/getReplies — simulating pass-through CRDT behavior.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let capturedThread: any = {
    // Pre-populate so that reply endpoints can find the existing thread
    id: threadId,
    noteId: forTask ? TASK_ID : NOTE_ID,
    anchorStart: new Uint8Array(0),
    anchorEnd: new Uint8Array(0),
    originalText: '',
    authorId: 'profile-1',
    authorName: 'existing-author',
    authorHandle: 'existing-author',
    content: 'existing',
    created: 1000,
    modified: 1000,
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let capturedReply: any = null;

  const noteDoc = {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    addCommentThread: jest.fn().mockImplementation((data: any) => {
      capturedThread = { ...data, id: threadId };
      return threadId;
    }),
    getCommentThread: jest.fn().mockImplementation(() => capturedThread),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    addReply: jest.fn().mockImplementation((_tid: string, data: any) => {
      capturedReply = { ...data, id: replyId };
      return replyId;
    }),
    getReplies: jest.fn().mockImplementation(() => (capturedReply ? [capturedReply] : [])),
    content: {},
    doc: {},
  };

  const noteRepo = {
    getNote: jest.fn().mockResolvedValue(forTask ? null : makeNote()),
  };

  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(forTask ? makeTask() : null),
  };

  const database = {
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getState: jest.fn().mockImplementation((key: string) => {
      if (key === 'username') return Promise.resolve('DB User');
      if (key === 'user_handle') return Promise.resolve('dbuser');
      return Promise.resolve(null);
    }),
    upsertCommentThread: jest.fn().mockResolvedValue(undefined),
    upsertCommentReply: jest.fn().mockResolvedValue(undefined),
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

  return { ctx, database, noteDoc };
}

describe('comment author identity', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = `/tmp/test-comment-author-${Date.now()}.sock`;
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  describe('POST /cli/notes/:noteId/comments', () => {
    it('uses authorName from body when provided', async () => {
      const { ctx, database } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/notes/${NOTE_ID}/comments`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        payload: { content: 'A comment', authorName: 'Drew' },
      });

      expect(res.statusCode).toBe(200);
      expect(database.upsertCommentThread).toHaveBeenCalledWith(
        expect.objectContaining({ authorName: 'Drew', authorHandle: 'drew' })
      );
    });

    it('falls back to DB state when authorName not in body', async () => {
      const { ctx, database } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/notes/${NOTE_ID}/comments`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        payload: { content: 'A comment' },
      });

      expect(res.statusCode).toBe(200);
      expect(database.upsertCommentThread).toHaveBeenCalledWith(
        expect.objectContaining({ authorName: 'DB User', authorHandle: 'dbuser' })
      );
    });

    it('derives handle by lowercasing and replacing spaces with hyphens', async () => {
      const { ctx, database } = buildMockContext();
      setCLIServerContext(ctx);

      await server.inject({
        method: 'POST',
        url: `/cli/notes/${NOTE_ID}/comments`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        payload: { content: 'A comment', authorName: 'Drew Bot' },
      });

      expect(database.upsertCommentThread).toHaveBeenCalledWith(
        expect.objectContaining({ authorName: 'Drew Bot', authorHandle: 'drew-bot' })
      );
    });
  });

  describe('POST /cli/notes/:noteId/comments/:threadId/replies', () => {
    it('uses authorName from body when provided', async () => {
      const { ctx, database } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/notes/${NOTE_ID}/comments/${THREAD_ID}/replies`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        payload: { content: 'A reply', authorName: 'Drew' },
      });

      expect(res.statusCode).toBe(200);
      expect(database.upsertCommentReply).toHaveBeenCalledWith(
        expect.objectContaining({ authorName: 'Drew', authorHandle: 'drew' })
      );
    });

    it('falls back to DB state when authorName not in body', async () => {
      const { ctx, database } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/notes/${NOTE_ID}/comments/${THREAD_ID}/replies`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        payload: { content: 'A reply' },
      });

      expect(res.statusCode).toBe(200);
      expect(database.upsertCommentReply).toHaveBeenCalledWith(
        expect.objectContaining({ authorName: 'DB User', authorHandle: 'dbuser' })
      );
    });
  });

  describe('POST /cli/tasks/:taskId/comments', () => {
    it('uses authorName from body when provided', async () => {
      const { ctx, database } = buildMockContext({ forTask: true });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/tasks/${TASK_ID}/comments`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        payload: { content: 'A comment', authorName: 'Drew' },
      });

      expect(res.statusCode).toBe(200);
      expect(database.upsertCommentThread).toHaveBeenCalledWith(
        expect.objectContaining({ authorName: 'Drew', authorHandle: 'drew' })
      );
    });

    it('falls back to DB state when authorName not in body', async () => {
      const { ctx, database } = buildMockContext({ forTask: true });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/tasks/${TASK_ID}/comments`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        payload: { content: 'A comment' },
      });

      expect(res.statusCode).toBe(200);
      expect(database.upsertCommentThread).toHaveBeenCalledWith(
        expect.objectContaining({ authorName: 'DB User', authorHandle: 'dbuser' })
      );
    });
  });

  describe('POST /cli/tasks/:taskId/comments/:threadId/replies', () => {
    it('uses authorName from body when provided', async () => {
      const { ctx, database } = buildMockContext({ forTask: true });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/tasks/${TASK_ID}/comments/${THREAD_ID}/replies`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        payload: { content: 'A reply', authorName: 'Drew' },
      });

      expect(res.statusCode).toBe(200);
      expect(database.upsertCommentReply).toHaveBeenCalledWith(
        expect.objectContaining({ authorName: 'Drew', authorHandle: 'drew' })
      );
    });

    it('falls back to DB state when authorName not in body', async () => {
      const { ctx, database } = buildMockContext({ forTask: true });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/tasks/${TASK_ID}/comments/${THREAD_ID}/replies`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        payload: { content: 'A reply' },
      });

      expect(res.statusCode).toBe(200);
      expect(database.upsertCommentReply).toHaveBeenCalledWith(
        expect.objectContaining({ authorName: 'DB User', authorHandle: 'dbuser' })
      );
    });
  });
});
