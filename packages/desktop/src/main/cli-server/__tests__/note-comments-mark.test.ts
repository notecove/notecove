/**
 * @jest-environment node
 *
 * Integration tests for POST /cli/notes/:noteId/comments with content mark
 *
 * Verifies:
 * - Comments created without mark params have empty anchors (existing behaviour)
 * - Comments created with markLine/markColStart/markColEnd get non-empty anchors
 * - originalText is auto-derived from the document at the specified range
 * - markText validation: errors when supplied text doesn't match the resolved text
 * - markText validation: succeeds when supplied text matches
 * - Partial mark params (missing some of the three required) return 400
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

import * as Y from 'yjs';
import { createCLIServer, setCLIServerContext } from '../cli-server.js';
import { markdownToProsemirror, prosemirrorJsonToYXmlFragment, NoteDoc } from '@notecove/shared';
import type { HandlerContext } from '../../ipc/handlers/types.js';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'test-note-comments-mark';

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

function buildDocWithContent(markdownContent: string): { ydoc: Y.Doc; noteDoc: NoteDoc } {
  const ydoc = new Y.Doc();
  const fragment = ydoc.getXmlFragment('content');
  const json = markdownToProsemirror(markdownContent);
  prosemirrorJsonToYXmlFragment(json, fragment);
  const noteDoc = new NoteDoc(NOTE_ID, ydoc);
  return { ydoc, noteDoc };
}

function buildMockContext(noteDoc: NoteDoc) {
  const noteRepo = {
    getNote: jest.fn().mockResolvedValue(makeNote()),
    upsertNote: jest.fn().mockResolvedValue(undefined),
  };

  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(null),
  };

  const database = {
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getProjectRepository: jest.fn().mockReturnValue({
      listProjects: jest.fn().mockResolvedValue([]),
    }),
    getState: jest
      .fn()
      .mockImplementation((key: string) =>
        key === 'username' ? Promise.resolve('Test User') : Promise.resolve('testuser')
      ),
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

  return { ctx, database };
}

describe('POST /cli/notes/:noteId/comments — content mark', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-comments-mark-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('creates comment with empty anchors when no mark params provided (existing behaviour)', async () => {
    const { noteDoc } = buildDocWithContent('Hello world');
    const { ctx, database } = buildMockContext(noteDoc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/${NOTE_ID}/comments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: { content: 'A plain comment' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { success: boolean; threadId: string; thread: unknown };
    expect(body.success).toBe(true);
    expect(body.threadId).toBeTruthy();
    expect(database.upsertCommentThread).toHaveBeenCalledWith(
      expect.objectContaining({
        anchorStart: expect.any(Uint8Array),
        anchorEnd: expect.any(Uint8Array),
      })
    );
    const call = database.upsertCommentThread.mock.calls[0][0] as {
      anchorStart: Uint8Array;
      anchorEnd: Uint8Array;
    };
    expect(call.anchorStart.length).toBe(0);
    expect(call.anchorEnd.length).toBe(0);
  });

  it('creates anchors and derives originalText when mark params provided', async () => {
    // Plain text: "Hello world" (single paragraph)
    // line 1, col 1-6 selects "Hello "
    const { noteDoc } = buildDocWithContent('Hello world');
    const { ctx, database } = buildMockContext(noteDoc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/${NOTE_ID}/comments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        content: 'Comment on Hello',
        markLine: 1,
        markColStart: 1,
        markColEnd: 6,
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { success: boolean; threadId: string };
    expect(body.success).toBe(true);

    const call = database.upsertCommentThread.mock.calls[0][0] as {
      anchorStart: Uint8Array;
      anchorEnd: Uint8Array;
      originalText: string;
    };
    // Anchors should be non-empty RelativePosition bytes
    expect(call.anchorStart.length).toBeGreaterThan(1);
    expect(call.anchorStart[0]).toBe(0xca);
    expect(call.anchorEnd.length).toBeGreaterThan(1);
    expect(call.anchorEnd[0]).toBe(0xca);
    // originalText should be the slice at [0, 5) = "Hello"
    expect(call.originalText).toBe('Hello');
  });

  it('creates anchors spanning multiple paragraphs correctly', async () => {
    // Plain text: "First\nSecond"
    // line 2, col 1-7 selects "Second"
    const { noteDoc } = buildDocWithContent('First\n\nSecond');
    const { ctx, database } = buildMockContext(noteDoc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/${NOTE_ID}/comments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        content: 'Comment on Second',
        markLine: 2,
        markColStart: 1,
        markColEnd: 7,
      },
    });

    expect(res.statusCode).toBe(200);
    const call = database.upsertCommentThread.mock.calls[0][0] as {
      anchorStart: Uint8Array;
      originalText: string;
    };
    expect(call.anchorStart.length).toBeGreaterThan(1);
    expect(call.originalText).toBe('Second');
  });

  it('succeeds when markText matches the resolved text', async () => {
    const { noteDoc } = buildDocWithContent('Hello world');
    const { ctx } = buildMockContext(noteDoc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/${NOTE_ID}/comments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        content: 'Comment',
        markLine: 1,
        markColStart: 1,
        markColEnd: 6,
        markText: 'Hello',
      },
    });

    expect(res.statusCode).toBe(200);
  });

  it('returns 400 when markText does not match the resolved text', async () => {
    const { noteDoc } = buildDocWithContent('Hello world');
    const { ctx } = buildMockContext(noteDoc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/${NOTE_ID}/comments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        content: 'Comment',
        markLine: 1,
        markColStart: 1,
        markColEnd: 6,
        markText: 'World', // doesn't match "Hello"
      },
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as { error: string };
    expect(body.error).toContain('markText mismatch');
  });

  it('returns 400 when only some mark params are provided (markLine missing)', async () => {
    const { noteDoc } = buildDocWithContent('Hello world');
    const { ctx } = buildMockContext(noteDoc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/${NOTE_ID}/comments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        content: 'Comment',
        markColStart: 1,
        markColEnd: 6,
      },
    });

    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when markLine and markColStart provided but markColEnd missing', async () => {
    const { noteDoc } = buildDocWithContent('Hello world');
    const { ctx } = buildMockContext(noteDoc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/${NOTE_ID}/comments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        content: 'Comment',
        markLine: 1,
        markColStart: 1,
      },
    });

    expect(res.statusCode).toBe(400);
  });
});
