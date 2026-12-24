/**
 * @jest-environment node
 *
 * Integration tests for GET /cli/tasks/:taskId?format=markdown-with-comments
 *
 * Verifies:
 * - Combined content + comment block returned in a single response
 * - Comment block contains thread IDs, authors, line numbers, originalText
 * - Resolved threads shown with [Resolved] tag
 * - Tasks with no comments return only markdown (no comment block)
 * - Other formats (markdown, json, text) unaffected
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
import { markdownToProsemirror, prosemirrorJsonToYXmlFragment } from '@notecove/shared';
import type { HandlerContext } from '../../ipc/handlers/types.js';
import type { FastifyInstance } from 'fastify';
import type { CommentThreadCache, CommentReplyCache } from '@notecove/shared';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const TASK_ID = 'test-task-mwc123';

function makeTask(overrides = {}) {
  return {
    id: TASK_ID,
    title: 'Test Task',
    sdId: 'sd-1',
    folderId: 'folder-1',
    projectId: 'project-1',
    stateId: 'todo',
    stateName: 'To Do',
    stateColor: '#6B7280',
    isTerminal: false,
    priority: 3,
    typeId: null,
    typeNames: [],
    parentTaskId: null,
    created: 1000,
    modified: 1000,
    deleted: false,
    pinned: false,
    contentPreview: '',
    contentText: '',
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    discoveredFromCount: 0,
    projectSlugPrefix: 'TEST',
    commentCount: 0,
    slug: {
      full: 'TEST-test:task',
      short: 'TEST-test',
      uniquePrefix: 'test',
      rest: 'task',
    },
    position: null,
    listPosition: 'a',
    folderListPosition: null,
    assigneeId: null,
    boardPositions: {},
    ...overrides,
  };
}

function makeLegacyAnchor(): Uint8Array {
  return new Uint8Array(new Uint32Array([0]).buffer);
}

function makeThread(
  overrides: Partial<CommentThreadCache & { replies: CommentReplyCache[] }> = {}
): CommentThreadCache & { replies: CommentReplyCache[] } {
  return {
    id: 'thread-aabbccdd-1234-5678-abcd-000000000001',
    noteId: TASK_ID,
    anchorStart: makeLegacyAnchor(),
    anchorEnd: makeLegacyAnchor(),
    originalText: 'some text',
    authorId: 'user-1',
    authorName: 'Drew',
    authorHandle: 'drew',
    content: 'This is a comment',
    contentJson: null,
    created: 1000,
    modified: 1000,
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
    replies: [],
    ...overrides,
  };
}

function buildMockContext(
  doc: Y.Doc,
  threads: (CommentThreadCache & { replies: CommentReplyCache[] })[] = []
) {
  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(makeTask()),
  };

  const projectRepo = {
    getTaskIdsForProject: jest.fn().mockResolvedValue([]),
    getActiveTaskIdsForProject: jest.fn().mockResolvedValue([]),
  };

  const database = {
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getProjectRepository: jest.fn().mockReturnValue(projectRepo),
    getCommentThreadsForNote: jest.fn().mockResolvedValue(threads),
    getRepliesForThread: jest
      .fn()
      .mockImplementation((threadId: string) =>
        Promise.resolve(threads.find((t) => t.id === threadId)?.replies ?? [])
      ),
  };

  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue(null),
    getDocument: jest.fn().mockReturnValue(doc),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, taskRepo, database };
}

describe('GET /cli/tasks/:taskId?format=markdown-with-comments', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`task-mwc-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns 200 with markdown content when task has no comments', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const json = markdownToProsemirror('# My Task\n\nSome description here.');
    prosemirrorJsonToYXmlFragment(json, fragment);

    const { ctx } = buildMockContext(doc, []);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}?format=markdown-with-comments&includeContent=true`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { description: string };
    expect(body.description).toContain('My Task');
    expect(body.description).toContain('Some description here');
    expect(body.description).not.toContain('## Comments');
  });

  it('appends comment block when task has comments', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const json = markdownToProsemirror('# My Task\n\nSome description here.');
    prosemirrorJsonToYXmlFragment(json, fragment);

    const thread = makeThread({ originalText: 'description here' });
    const { ctx } = buildMockContext(doc, [thread]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}?format=markdown-with-comments&includeContent=true`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { description: string };
    expect(body.description).toContain('## Comments');
    expect(body.description).toContain('Drew');
    expect(body.description).toContain('This is a comment');
    expect(body.description).toContain('"description here"');
  });

  it('shows [Resolved] for resolved threads', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Hello'), fragment);

    const thread = makeThread({ resolved: true, resolvedBy: 'user-1' });
    const { ctx } = buildMockContext(doc, [thread]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}?format=markdown-with-comments&includeContent=true`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { description: string };
    expect(body.description).toContain('[Resolved]');
  });

  it('includes replies in the comment block', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Hello'), fragment);

    const thread = makeThread({
      replies: [
        {
          id: 'reply-1',
          threadId: 'thread-aabbccdd-1234-5678-abcd-000000000001',
          authorId: 'claude-id',
          authorName: 'Claude',
          authorHandle: 'claude',
          content: 'Thanks for the task',
          contentJson: null,
          created: 2000,
          modified: 2000,
        },
      ],
    });
    const { ctx } = buildMockContext(doc, [thread]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}?format=markdown-with-comments&includeContent=true`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { description: string };
    expect(body.description).toContain('Claude');
    expect(body.description).toContain('Thanks for the task');
  });

  it('does not affect format=markdown (no comment block)', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Hello world'), fragment);

    const thread = makeThread();
    const { ctx } = buildMockContext(doc, [thread]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}?format=markdown&includeContent=true`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { description: string };
    expect(body.description).not.toContain('## Comments');
  });

  it('returns 404 for unknown task', async () => {
    const doc = new Y.Doc();
    const { ctx, taskRepo } = buildMockContext(doc, []);
    taskRepo.getTask.mockResolvedValue(null);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/nonexistent?format=markdown-with-comments&includeContent=true`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(404);
  });
});
