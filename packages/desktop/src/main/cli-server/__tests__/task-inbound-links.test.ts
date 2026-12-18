/**
 * @jest-environment node
 *
 * Tests for GET /cli/tasks/:taskId/inbound-links endpoint.
 *
 * Returns all notes and tasks that contain an inbound link (backlink) to the
 * specified task. Supports optional ?type=all|notes|tasks filtering.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import type { BacklinkItem } from '@notecove/shared';
import { testSocketPath } from './test-socket-path';
import * as scopeResolver from '../../cli-auth/cli-scope-resolver';

const actualScopeResolver = jest.requireActual<typeof scopeResolver>(
  '../../cli-auth/cli-scope-resolver'
);

jest.mock('../../cli-auth/cli-scope-resolver', () => ({
  ...jest.requireActual('../../cli-auth/cli-scope-resolver'),
  resolveAccessScope: jest.fn(),
}));

const AUTH_HEADER = 'Bearer test-secret';
const TASK_ID = 'task-inbound-links-test-abc123';

const baseTask = {
  id: TASK_ID,
  noteId: TASK_ID,
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: 'folder-1',
  projectId: 'project-1',
  stateId: 'state-todo',
  priority: 3,
  created: 1000000,
  modified: 2000000,
  deleted: false,
  pinned: false,
  contentPreview: '',
};

const noteBacklink: BacklinkItem = {
  id: 'note-backlink-id',
  title: 'A note that links here',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: 1000000,
  modified: 2000000,
  deleted: false,
  pinned: false,
  contentPreview: 'Some preview text',
  contentText: 'Some preview text',
};

const taskBacklink: BacklinkItem = {
  id: 'task-backlink-id',
  title: 'A task that links here',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: 1000000,
  modified: 2000000,
  deleted: false,
  pinned: false,
  contentPreview: 'Task preview',
  contentText: 'Task preview',
  task: {
    projectSlugPrefix: 'WORK',
    slug: 'WORK-abc',
    stateName: 'Doing',
    stateColor: '#22C55E',
  },
};

function buildMockContext(backlinks: BacklinkItem[], taskExists = true) {
  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(taskExists ? baseTask : null),
  };

  const db = {
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getBacklinksEnriched: jest.fn().mockResolvedValue(backlinks),
  };

  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue(null),
    getDocument: jest.fn().mockReturnValue(undefined),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  const ctx = {
    database: db,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, taskRepo, db };
}

describe('GET /cli/tasks/:taskId/inbound-links', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    (scopeResolver.resolveAccessScope as jest.Mock).mockImplementation(
      actualScopeResolver.resolveAccessScope
    );
    const socketPath = testSocketPath(`task-inbound-links-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns all backlinks for a task', async () => {
    const { ctx } = buildMockContext([noteBacklink, taskBacklink]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}/inbound-links`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { backlinks: BacklinkItem[] };
    expect(body.backlinks).toHaveLength(2);
  });

  it('returns empty array when no backlinks exist', async () => {
    const { ctx } = buildMockContext([]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}/inbound-links`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { backlinks: BacklinkItem[] };
    expect(body.backlinks).toHaveLength(0);
  });

  it('returns 404 when task does not exist', async () => {
    const { ctx } = buildMockContext([], false);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/nonexistent-task-id/inbound-links`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(404);
  });

  it('returns 401 without auth token', async () => {
    const { ctx } = buildMockContext([noteBacklink]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}/inbound-links`,
    });

    expect(res.statusCode).toBe(401);
  });

  it('filters to notes only when ?type=notes', async () => {
    const { ctx } = buildMockContext([noteBacklink, taskBacklink]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}/inbound-links?type=notes`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { backlinks: BacklinkItem[] };
    expect(body.backlinks).toHaveLength(1);
    expect(body.backlinks[0]!.id).toBe('note-backlink-id');
  });

  it('filters to tasks only when ?type=tasks', async () => {
    const { ctx } = buildMockContext([noteBacklink, taskBacklink]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}/inbound-links?type=tasks`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { backlinks: BacklinkItem[] };
    expect(body.backlinks).toHaveLength(1);
    expect(body.backlinks[0]!.id).toBe('task-backlink-id');
  });

  it('returns all backlinks when ?type=all', async () => {
    const { ctx } = buildMockContext([noteBacklink, taskBacklink]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}/inbound-links?type=all`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { backlinks: BacklinkItem[] };
    expect(body.backlinks).toHaveLength(2);
  });

  it('each backlink has required fields', async () => {
    const { ctx } = buildMockContext([noteBacklink]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}/inbound-links`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { backlinks: BacklinkItem[] };
    const backlink = body.backlinks[0]!;
    expect(backlink).toHaveProperty('id');
    expect(backlink).toHaveProperty('title');
    expect(backlink).toHaveProperty('contentPreview');
  });

  it('excludes backlinks outside the caller scoped token is restricted to (gh#123 Phase 12)', async () => {
    const authorizedBacklink = { ...noteBacklink, id: 'authorized-note', sdId: 'sd-1' };
    const unauthorizedBacklink = { ...taskBacklink, id: 'unauthorized-task', sdId: 'sd-other' };
    const { ctx } = buildMockContext([authorizedBacklink, unauthorizedBacklink]);
    setCLIServerContext(ctx);

    (scopeResolver.resolveAccessScope as jest.Mock).mockResolvedValue({
      projectIds: new Set(['project-1']),
      hasNotesAccess: true,
      sdIds: new Set(['sd-1']),
      folderIds: null,
      hasSdAdminAccess: false,
      hasEventsSubscribeAccess: false,
    });

    const res = await server.inject({
      method: 'GET',
      url: `/cli/tasks/${TASK_ID}/inbound-links`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { backlinks: BacklinkItem[] };
    expect(body.backlinks).toHaveLength(1);
    expect(body.backlinks[0]!.id).toBe('authorized-note');
  });
});
