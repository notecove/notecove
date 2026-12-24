/**
 * @jest-environment node
 *
 * Rich comment input over the CLI API: markdown (default) or ProseMirror JSON
 * is converted to a sanitized `contentJson`; new comments store no legacy `content`.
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
const NOTE_ID = 'test-note-rich-001';
const TASK_ID = '00000000-0000-4000-a000-000000000099';
const THREAD_ID = 'thread-rich-test-001';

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
  const replyId = 'reply-rich-001';

  // Track what was passed to addCommentThread/addReply so we can reflect it back
  // from getCommentThread/getReplies — simulating pass-through CRDT behavior.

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

  let capturedReply: any = null;

  const noteDoc = {
    addCommentThread: jest.fn().mockImplementation((data: any) => {
      capturedThread = { ...data, id: threadId };
      return threadId;
    }),
    getCommentThread: jest.fn().mockImplementation(() => capturedThread),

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
    getProjectRepository: jest.fn().mockReturnValue({
      listProjects: jest.fn().mockResolvedValue([]),
    }),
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

const post = (server: FastifyInstance, url: string, payload: unknown) =>
  server.inject({
    method: 'POST',
    url,
    headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
    payload: payload as object,
  });

const endpoints = [
  {
    name: 'note thread',
    forTask: false,
    url: `/cli/notes/${NOTE_ID}/comments`,
    upsert: 'upsertCommentThread' as const,
  },
  {
    name: 'note reply',
    forTask: false,
    url: `/cli/notes/${NOTE_ID}/comments/${THREAD_ID}/replies`,
    upsert: 'upsertCommentReply' as const,
  },
  {
    name: 'task thread',
    forTask: true,
    url: `/cli/tasks/${TASK_ID}/comments`,
    upsert: 'upsertCommentThread' as const,
  },
  {
    name: 'task reply',
    forTask: true,
    url: `/cli/tasks/${TASK_ID}/comments/${THREAD_ID}/replies`,
    upsert: 'upsertCommentReply' as const,
  },
];

describe('rich comment input via CLI API', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    server = await createCLIServer({ socketPath: testSocketPath(`comment-rich-${Date.now()}`) });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  describe.each(endpoints)('$name', ({ forTask, url, upsert }) => {
    it('stores markdown as contentJson and no legacy content', async () => {
      const { ctx, database } = buildMockContext({ forTask });
      setCLIServerContext(ctx);

      const res = await post(server, url, { content: '**bold** and a [link](https://x.test)' });

      expect(res.statusCode).toBe(200);
      const saved = (database[upsert] as jest.Mock).mock.calls[0][0];
      expect(saved.content).toBe('');
      const doc = JSON.parse(saved.contentJson);
      expect(doc.type).toBe('doc');
      expect(saved.contentJson).toContain('"bold"');
      expect(saved.contentJson).toContain('https://x.test');
    });

    it('accepts ProseMirror JSON with format=prosemirror and sanitizes it', async () => {
      const { ctx, database } = buildMockContext({ forTask });
      setCLIServerContext(ctx);
      const pm = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'hi',
                marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
              },
            ],
          },
        ],
      };

      const res = await post(server, url, {
        content: JSON.stringify(pm),
        format: 'prosemirror',
      });

      expect(res.statusCode).toBe(200);
      const saved = (database[upsert] as jest.Mock).mock.calls[0][0];
      expect(saved.contentJson).toContain('"hi"');
      expect(saved.contentJson).not.toContain('javascript');
    });

    it('rejects invalid ProseMirror JSON with 400', async () => {
      const { ctx, database } = buildMockContext({ forTask });
      setCLIServerContext(ctx);

      const res = await post(server, url, { content: 'not json', format: 'prosemirror' });

      expect(res.statusCode).toBe(400);
      expect(res.json().error).toMatch(/ProseMirror/);
      expect(database[upsert]).not.toHaveBeenCalled();
    });

    it('rejects an unknown format with 400', async () => {
      const { ctx } = buildMockContext({ forTask });
      setCLIServerContext(ctx);

      const res = await post(server, url, { content: 'x', format: 'html' });

      expect(res.statusCode).toBe(400);
    });

    it('still rejects empty content', async () => {
      const { ctx } = buildMockContext({ forTask });
      setCLIServerContext(ctx);

      const res = await post(server, url, { content: '   ' });

      expect(res.statusCode).toBe(400);
    });
  });

  describe.each([
    { name: 'note', forTask: false, url: `/cli/notes/${NOTE_ID}/comments` },
    { name: 'task', forTask: true, url: `/cli/tasks/${TASK_ID}/comments` },
  ])('GET $name comments', ({ forTask, url }) => {
    const richJson = JSON.stringify({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'rich', marks: [{ type: 'bold' }] }],
        },
      ],
    });

    function setup() {
      const { ctx, database } = buildMockContext({ forTask });
      const base = {
        authorId: 'a',
        authorName: 'A',
        authorHandle: 'a',
        created: 1,
        modified: 1,
      };
      const d = database as any;
      d.getCommentThreadsForNote = jest.fn().mockResolvedValue([
        {
          ...base,
          id: 'rich-thread',
          noteId: forTask ? TASK_ID : NOTE_ID,
          anchorStart: new Uint8Array(0),
          anchorEnd: new Uint8Array(0),
          originalText: '',
          content: '',
          contentJson: richJson,
          resolved: false,
          resolvedBy: null,
          resolvedAt: null,
        },
        {
          ...base,
          id: 'legacy-thread',
          noteId: forTask ? TASK_ID : NOTE_ID,
          anchorStart: new Uint8Array(0),
          anchorEnd: new Uint8Array(0),
          originalText: '',
          content: 'legacy text',
          contentJson: null,
          resolved: false,
          resolvedBy: null,
          resolvedAt: null,
        },
      ]);
      d.getRepliesForThread = jest
        .fn()
        .mockResolvedValue([
          { ...base, id: 'r1', threadId: 'rich-thread', content: '', contentJson: richJson },
        ]);
      setCLIServerContext(ctx);
    }

    const get = (u: string) =>
      server.inject({ method: 'GET', url: u, headers: { authorization: AUTH_HEADER } });

    it('returns markdown content and omits contentJson by default', async () => {
      setup();
      const res = await get(url);
      expect(res.statusCode).toBe(200);
      const [rich, legacy] = res.json();
      expect(rich.content).toContain('**rich**');
      expect(rich).not.toHaveProperty('contentJson');
      expect(rich.replies[0].content).toContain('**rich**');
      expect(rich.replies[0]).not.toHaveProperty('contentJson');
      expect(legacy.content).toBe('legacy text');
    });

    it('includes contentJson when requested via ?fields=contentJson', async () => {
      setup();
      const res = await get(`${url}?fields=contentJson`);
      expect(res.statusCode).toBe(200);
      const [rich, legacy] = res.json();
      expect(rich.contentJson).toBe(richJson);
      expect(rich.replies[0].contentJson).toBe(richJson);
      expect(legacy.contentJson).toBeNull();
    });

    it('rejects an unknown field with 400', async () => {
      setup();
      const res = await get(`${url}?fields=anchorStart`);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toMatch(/anchorStart/);
    });
  });
});
