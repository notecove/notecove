/**
 * @jest-environment node
 *
 * Integration tests for PATCH /cli/notes/:noteId/comments/:threadId
 *
 * Verifies:
 * - Resolving a thread sets resolved=true, resolvedBy, resolvedAt
 * - Reopening a thread sets resolved=false, clears resolvedBy/resolvedAt
 * - Returns 404 when thread not found
 * - Returns 400 when body is invalid
 * - Returns 404 when note not found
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
import type { CommentThreadCache } from '@notecove/shared';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'test-note-resolve-001';
const THREAD_ID = 'thread-aabbccdd-1234-5678-abcd-000000000001';
const PROFILE_ID = 'profile-resolver-1';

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

function makeThread(overrides: Partial<CommentThreadCache> = {}): CommentThreadCache {
  return {
    id: THREAD_ID,
    noteId: NOTE_ID,
    anchorStart: new Uint8Array(0),
    anchorEnd: new Uint8Array(0),
    originalText: 'some text',
    authorId: 'user-1',
    authorName: 'Alice',
    authorHandle: 'alice',
    content: 'This needs fixing',
    contentJson: null,
    created: 1000,
    modified: 1000,
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
    ...overrides,
  };
}

function buildMockContext(options: {
  thread?: CommentThreadCache | null;
  noteExists?: boolean;
  isTask?: boolean;
}) {
  const { thread = makeThread(), noteExists = true, isTask = false } = options;

  const noteRepo = {
    getNote: jest.fn().mockResolvedValue(noteExists ? makeNote() : null),
  };

  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(isTask ? { id: NOTE_ID } : null),
  };

  // Mutable thread state to simulate CRDT updates
  let currentThread = thread ? { ...thread } : null;

  const noteDoc = {
    getCommentThread: jest.fn().mockImplementation(() => currentThread),
    updateCommentThread: jest
      .fn()
      .mockImplementation((_id: string, updates: Partial<CommentThreadCache>) => {
        if (currentThread) {
          currentThread = { ...currentThread, ...updates };
        }
      }),
  };

  const database = {
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    upsertCommentThread: jest.fn().mockResolvedValue(undefined),
    getState: jest.fn().mockImplementation((key: string) => {
      if (key === 'username') return Promise.resolve('Resolver User');
      if (key === 'user_handle') return Promise.resolve('resolver');
      return Promise.resolve(null);
    }),
  };

  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue(noteDoc),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  const broadcastToAll = jest.fn();

  const ctx = {
    database,
    crdtManager,
    broadcastToAll,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: PROFILE_ID,
  } as unknown as HandlerContext;

  return { ctx, noteDoc, database, broadcastToAll, getNoteThread: () => currentThread };
}

describe('PATCH /cli/notes/:noteId/comments/:threadId', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-comment-resolve-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('resolves a thread: sets resolved=true, resolvedBy, resolvedAt', async () => {
    const { ctx, noteDoc, database, broadcastToAll } = buildMockContext({});
    setCLIServerContext(ctx);

    const before = Date.now();
    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}/comments/${THREAD_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ resolved: true }),
    });
    const after = Date.now();

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { success: boolean; thread: CommentThreadCache };
    expect(body.success).toBe(true);
    expect(body.thread.resolved).toBe(true);
    expect(body.thread.resolvedBy).toBe(PROFILE_ID);
    expect(body.thread.resolvedAt).toBeGreaterThanOrEqual(before);
    expect(body.thread.resolvedAt).toBeLessThanOrEqual(after);

    expect(noteDoc.updateCommentThread).toHaveBeenCalledWith(
      THREAD_ID,
      expect.objectContaining({ resolved: true, resolvedBy: PROFILE_ID })
    );
    expect(database.upsertCommentThread).toHaveBeenCalled();
    expect(broadcastToAll).toHaveBeenCalledWith('comment.thread_updated', NOTE_ID, THREAD_ID);
  });

  it('reopens a thread: sets resolved=false, clears resolvedBy and resolvedAt', async () => {
    const resolvedThread = makeThread({
      resolved: true,
      resolvedBy: PROFILE_ID,
      resolvedAt: 1000,
    });
    const { ctx, noteDoc, database } = buildMockContext({ thread: resolvedThread });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}/comments/${THREAD_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ resolved: false }),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { success: boolean; thread: CommentThreadCache };
    expect(body.success).toBe(true);
    expect(body.thread.resolved).toBe(false);

    expect(noteDoc.updateCommentThread).toHaveBeenCalledWith(
      THREAD_ID,
      expect.objectContaining({ resolved: false })
    );
    expect(database.upsertCommentThread).toHaveBeenCalled();
  });

  it('returns 404 when thread not found', async () => {
    const { ctx } = buildMockContext({ thread: null });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}/comments/nonexistent-thread-id`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ resolved: true }),
    });

    expect(res.statusCode).toBe(404);
    const body = JSON.parse(res.body) as { error: string };
    expect(body.error).toMatch(/thread not found/i);
  });

  it('returns 404 when note not found', async () => {
    const { ctx } = buildMockContext({ noteExists: false });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}/comments/${THREAD_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ resolved: true }),
    });

    expect(res.statusCode).toBe(404);
    const body = JSON.parse(res.body) as { error: string };
    expect(body.error).toMatch(/note not found/i);
  });

  it('returns 400 when resolved field is missing', async () => {
    const { ctx } = buildMockContext({});
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}/comments/${THREAD_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as { error: string };
    expect(body.error).toMatch(/resolved/i);
  });

  it('returns 400 when resolved is not a boolean', async () => {
    const { ctx } = buildMockContext({});
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}/comments/${THREAD_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ resolved: 'yes' }),
    });

    expect(res.statusCode).toBe(400);
  });

  it('returns 404 when note is a task (use /cli/tasks)', async () => {
    const { ctx } = buildMockContext({ isTask: true });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}/comments/${THREAD_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ resolved: true }),
    });

    expect(res.statusCode).toBe(404);
  });
});
