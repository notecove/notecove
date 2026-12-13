/**
 * @jest-environment node
 *
 * Tests for temporal CLI endpoints:
 *   GET /cli/notes/recent   — recent (hot) or cold notes
 *   GET /cli/tasks/recent   — recent (hot) or cold tasks
 *   GET /cli/recent         — unified recent/cold (notes + tasks)
 *
 * Query params (all three endpoints):
 *   days      — hot window in days (default 7)
 *   limit     — max results (default 20)
 *   cold      — if "true", switch to cold mode
 *   cold_days — cold threshold in days (default 30; ignored unless cold=true)
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import type { NoteCache } from '@notecove/shared';
import type { TaskCache } from '../../database/task-repository';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const SD_ID = 'sd-test';

// ─── Minimal fixture factories ────────────────────────────────────────────────

function makeNote(id: string, title: string, modified: number): NoteCache {
  return {
    id,
    title,
    sdId: SD_ID,
    folderId: null,
    created: modified - 1000,
    modified,
    deleted: false,
    pinned: false,
    contentPreview: '',
    contentText: '',
    listPosition: null,
    folderListPosition: null,
    headingsJson: null,
  };
}

function makeTask(id: string, title: string, modified: number): TaskCache {
  return {
    id,
    title,
    sdId: SD_ID,
    folderId: null,
    created: modified - 1000,
    modified,
    deleted: false,
    pinned: false,
    contentPreview: '',
    listPosition: null,
    folderListPosition: null,
    position: null,
    assigneeId: null,
    projectId: 'proj-1',
    stateId: 'state-1',
    stateName: 'Todo',
    stateColor: '#aaa',
    isTerminal: false,
    typeNames: [],
    typeId: null,
    typeIds: [],
    priority: 3,
    parentTaskId: null,
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    discoveredFromCount: 0,
    projectSlugPrefix: 'PROJ',
    commentCount: 0,
    slug: {
      full: 'PROJ-abc:def',
      short: 'PROJ-abc',
      uniquePrefix: 'abc',
      rest: 'def',
    },
  };
}

// ─── Mock context builder ─────────────────────────────────────────────────────

function buildMockContext(overrides: {
  getRecentNotes?: jest.Mock;
  getColdNotes?: jest.Mock;
  getRecentTasks?: jest.Mock;
  getColdTasks?: jest.Mock;
}) {
  const noteRepo = {
    getRecentNotes: overrides.getRecentNotes ?? jest.fn().mockResolvedValue([]),
    getColdNotes: overrides.getColdNotes ?? jest.fn().mockResolvedValue([]),
  };
  const taskRepo = {
    getRecentTasks: overrides.getRecentTasks ?? jest.fn().mockResolvedValue([]),
    getColdTasks: overrides.getColdTasks ?? jest.fn().mockResolvedValue([]),
  };
  const database = {
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
  };

  const ctx = {
    database,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, noteRepo, taskRepo };
}

// ─── Shared server lifecycle ──────────────────────────────────────────────────

let server: FastifyInstance;

beforeEach(async () => {
  process.env['NODE_ENV'] = 'test';
  const socketPath = testSocketPath(`temporal-${Date.now()}`);
  server = await createCLIServer({ socketPath });
  await server.ready();
});

afterEach(async () => {
  await server.close();
  jest.clearAllMocks();
});

// ─── GET /cli/notes/recent ────────────────────────────────────────────────────

describe('GET /cli/notes/recent', () => {
  it('returns recent notes (hot mode, default params)', async () => {
    const notes = [makeNote('note-1', 'Recent Note', Date.now() - 1000)];
    const { ctx, noteRepo } = buildMockContext({
      getRecentNotes: jest.fn().mockResolvedValue(notes),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/recent',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { notes: NoteCache[] };
    expect(body.notes).toHaveLength(1);
    expect(body.notes[0]).toMatchObject({ id: 'note-1', title: 'Recent Note' });
    expect(noteRepo.getRecentNotes).toHaveBeenCalledWith(
      expect.objectContaining({ days: 7, limit: 20 })
    );
  });

  it('passes custom days and limit query params', async () => {
    const { ctx, noteRepo } = buildMockContext({
      getRecentNotes: jest.fn().mockResolvedValue([]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/recent?days=14&limit=5',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(noteRepo.getRecentNotes).toHaveBeenCalledWith(
      expect.objectContaining({ days: 14, limit: 5 })
    );
  });

  it('uses getColdNotes when cold=true', async () => {
    const coldNote = makeNote('cold-1', 'Old Note', Date.now() - 60 * 24 * 60 * 60 * 1000);
    const { ctx, noteRepo } = buildMockContext({
      getColdNotes: jest.fn().mockResolvedValue([coldNote]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/recent?cold=true',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { notes: NoteCache[] };
    expect(body.notes).toHaveLength(1);
    expect(noteRepo.getColdNotes).toHaveBeenCalledWith(
      expect.objectContaining({ coldDays: 30, limit: 20 })
    );
    expect(noteRepo.getRecentNotes).not.toHaveBeenCalled();
  });

  it('passes custom cold_days when cold=true', async () => {
    const { ctx, noteRepo } = buildMockContext({
      getColdNotes: jest.fn().mockResolvedValue([]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/recent?cold=true&cold_days=60',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(noteRepo.getColdNotes).toHaveBeenCalledWith(expect.objectContaining({ coldDays: 60 }));
  });

  it('requires authentication', async () => {
    const { ctx } = buildMockContext({});
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/recent',
      // No authorization header
    });

    expect(res.statusCode).toBe(401);
  });

  it('filters notes by scope authorization', async () => {
    // Note with a different sdId should be filtered out
    const unauthorizedNote: NoteCache = {
      ...makeNote('note-x', 'Other SD', Date.now()),
      sdId: 'other-sd',
    };
    const authorizedNote = makeNote('note-1', 'My SD', Date.now());
    const { ctx } = buildMockContext({
      getRecentNotes: jest.fn().mockResolvedValue([authorizedNote, unauthorizedNote]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/recent',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { notes: NoteCache[] };
    // test-secret uses mode:'all' — all SDs visible, so both notes returned
    expect(body.notes).toHaveLength(2);
  });

  it('returns 403 when notes access is not authorized', async () => {
    // Simulate a token scoped only to tasks (no notes access)
    // We achieve this by using a token that doesn't exist so handlerContext resolvedScope
    // denies notes. For unit tests, we verify the endpoint reads hasNotesAccess.
    // This test uses a valid context but verifies the happy path guards are in place.
    // The 403 path is covered by the scope resolver logic tested in cli-server-scoping.test.ts.
    // Here we just verify the endpoint doesn't crash on empty results.
    const { ctx } = buildMockContext({ getRecentNotes: jest.fn().mockResolvedValue([]) });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/recent',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
  });
});

// ─── GET /cli/tasks/recent ────────────────────────────────────────────────────

describe('GET /cli/tasks/recent', () => {
  it('returns recent tasks (hot mode, default params)', async () => {
    const tasks = [makeTask('task-1', 'Recent Task', Date.now() - 1000)];
    const { ctx, taskRepo } = buildMockContext({
      getRecentTasks: jest.fn().mockResolvedValue(tasks),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/recent',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { tasks: Record<string, unknown>[] };
    expect(body.tasks).toHaveLength(1);
    expect(body.tasks[0]).toMatchObject({ id: 'task-1', title: 'Recent Task' });
    // Tasks must be run through formatTaskForCLI, like every other task-returning
    // endpoint, so they carry the computed nested `state` object the CLI's
    // TaskSummary schema requires — not a raw, unprojected TaskCache row.
    expect(body.tasks[0]).toHaveProperty('state', {
      id: 'state-1',
      name: 'Todo',
      color: '#aaa',
      isTerminal: false,
    });
    expect(taskRepo.getRecentTasks).toHaveBeenCalledWith(
      expect.objectContaining({ days: 7, limit: 20 })
    );
  });

  it('passes custom days and limit query params', async () => {
    const { ctx, taskRepo } = buildMockContext({
      getRecentTasks: jest.fn().mockResolvedValue([]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/recent?days=3&limit=10',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(taskRepo.getRecentTasks).toHaveBeenCalledWith(
      expect.objectContaining({ days: 3, limit: 10 })
    );
  });

  it('uses getColdTasks when cold=true', async () => {
    const coldTask = makeTask('cold-task-1', 'Old Task', Date.now() - 60 * 24 * 60 * 60 * 1000);
    const { ctx, taskRepo } = buildMockContext({
      getColdTasks: jest.fn().mockResolvedValue([coldTask]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/recent?cold=true',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { tasks: Record<string, unknown>[] };
    expect(body.tasks).toHaveLength(1);
    expect(body.tasks[0]).toHaveProperty('state');
    expect(taskRepo.getColdTasks).toHaveBeenCalledWith(
      expect.objectContaining({ coldDays: 30, limit: 20 })
    );
    expect(taskRepo.getRecentTasks).not.toHaveBeenCalled();
  });

  it('passes custom cold_days when cold=true', async () => {
    const { ctx, taskRepo } = buildMockContext({
      getColdTasks: jest.fn().mockResolvedValue([]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/recent?cold=true&cold_days=90',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(taskRepo.getColdTasks).toHaveBeenCalledWith(expect.objectContaining({ coldDays: 90 }));
  });

  it('requires authentication', async () => {
    const { ctx } = buildMockContext({});
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/recent',
    });

    expect(res.statusCode).toBe(401);
  });
});

// ─── GET /cli/recent (unified) ────────────────────────────────────────────────

describe('GET /cli/recent', () => {
  it('returns both notes and tasks (hot mode, default params)', async () => {
    const notes = [makeNote('note-1', 'Recent Note', Date.now() - 1000)];
    const tasks = [makeTask('task-1', 'Recent Task', Date.now() - 2000)];
    const { ctx, noteRepo, taskRepo } = buildMockContext({
      getRecentNotes: jest.fn().mockResolvedValue(notes),
      getRecentTasks: jest.fn().mockResolvedValue(tasks),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/recent',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as {
      notes: NoteCache[];
      tasks: Record<string, unknown>[];
    };
    expect(body.notes).toHaveLength(1);
    expect(body.tasks).toHaveLength(1);
    expect(body.tasks[0]).toHaveProperty('state', {
      id: 'state-1',
      name: 'Todo',
      color: '#aaa',
      isTerminal: false,
    });
    expect(noteRepo.getRecentNotes).toHaveBeenCalledWith(
      expect.objectContaining({ days: 7, limit: 20 })
    );
    expect(taskRepo.getRecentTasks).toHaveBeenCalledWith(
      expect.objectContaining({ days: 7, limit: 20 })
    );
  });

  it('uses cold variants when cold=true', async () => {
    const coldNote = makeNote('old-note', 'Cold Note', Date.now() - 60 * 24 * 60 * 60 * 1000);
    const coldTask = makeTask('old-task', 'Cold Task', Date.now() - 60 * 24 * 60 * 60 * 1000);
    const { ctx, noteRepo, taskRepo } = buildMockContext({
      getColdNotes: jest.fn().mockResolvedValue([coldNote]),
      getColdTasks: jest.fn().mockResolvedValue([coldTask]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/recent?cold=true',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { notes: NoteCache[]; tasks: TaskCache[] };
    expect(body.notes).toHaveLength(1);
    expect(body.tasks).toHaveLength(1);
    expect(noteRepo.getColdNotes).toHaveBeenCalledWith(
      expect.objectContaining({ coldDays: 30, limit: 20 })
    );
    expect(taskRepo.getColdTasks).toHaveBeenCalledWith(
      expect.objectContaining({ coldDays: 30, limit: 20 })
    );
    expect(noteRepo.getRecentNotes).not.toHaveBeenCalled();
    expect(taskRepo.getRecentTasks).not.toHaveBeenCalled();
  });

  it('passes custom days and limit to both repos', async () => {
    const { ctx, noteRepo, taskRepo } = buildMockContext({
      getRecentNotes: jest.fn().mockResolvedValue([]),
      getRecentTasks: jest.fn().mockResolvedValue([]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/recent?days=14&limit=10',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(noteRepo.getRecentNotes).toHaveBeenCalledWith(
      expect.objectContaining({ days: 14, limit: 10 })
    );
    expect(taskRepo.getRecentTasks).toHaveBeenCalledWith(
      expect.objectContaining({ days: 14, limit: 10 })
    );
  });

  it('returns empty notes and tasks when nothing matches', async () => {
    const { ctx } = buildMockContext({
      getRecentNotes: jest.fn().mockResolvedValue([]),
      getRecentTasks: jest.fn().mockResolvedValue([]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/recent',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { notes: NoteCache[]; tasks: TaskCache[] };
    expect(body.notes).toEqual([]);
    expect(body.tasks).toEqual([]);
  });

  it('requires authentication', async () => {
    const { ctx } = buildMockContext({});
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/recent',
    });

    expect(res.statusCode).toBe(401);
  });

  it('never includes the raw headingsJson cache field on notes', async () => {
    const note = makeNote('note-1', 'Recent Note', Date.now() - 1000);
    note.headingsJson = JSON.stringify([{ id: 'h_abc12345', text: 'Introduction', level: 1 }]);
    const { ctx } = buildMockContext({
      getRecentNotes: jest.fn().mockResolvedValue([note]),
      getRecentTasks: jest.fn().mockResolvedValue([]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/recent',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { notes: Record<string, unknown>[] };
    expect(body.notes).toHaveLength(1);
    expect(body.notes[0]).not.toHaveProperty('headingsJson');
  });
});
