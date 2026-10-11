/**
 * @jest-environment node
 *
 * Tests for GET /cli/context/snapshot
 *
 * Returns a ContextSnapshot: hot items (with momentum scores), cold items,
 * and discovered topology (wings). Uses EventLogRepository for momentum data
 * and existing getColdNotes/getColdTasks for cold items.
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import type { NoteCache } from '@notecove/shared';
import type { TaskCache } from '../../database/task-repository';
import { EventLogRepository } from '../../database/event-log-repository';
import type { NotecoveEvent } from '../../events/event-types';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const SD_ID = 'sd-test';
const NOW_MS = 1_745_000_000_000;

// ─── Fixture factories ────────────────────────────────────────────────────────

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
    contentPreview: 'preview text',
    contentText: 'preview text',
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
    contentPreview: 'preview text',
    listPosition: null,
    folderListPosition: null,
    position: null,
    assigneeId: null,
    projectId: 'proj-1',
    stateId: 'state-1',
    stateName: 'Doing',
    stateColor: '#3B82F6',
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
    slug: { full: 'PROJ-abc:def', short: 'PROJ-abc', uniquePrefix: 'abc', rest: 'def' },
  };
}

function makeEvent(
  itemId: string,
  type: string,
  ageMs: number,
  itemType: 'note' | 'task' = 'note'
): NotecoveEvent {
  return {
    id: `evt-${itemId}-${type}-${ageMs}`,
    type,
    timestamp: new Date(NOW_MS - ageMs).toISOString(),
    source: 'local',
    item: { type: itemType, id: itemId },
    payload: {},
  };
}

const H1 = 60 * 60 * 1000;
const DAY = 24 * H1;

// ─── Mock context builder ─────────────────────────────────────────────────────

function buildMockContext(
  overrides: {
    getNotes?: jest.Mock;
    getTasks?: jest.Mock;
    getColdNotes?: jest.Mock;
    getColdTasks?: jest.Mock;
  } = {}
) {
  const adapter = {
    get: jest.fn().mockResolvedValue(null),
    all: jest.fn().mockResolvedValue([]),
    exec: jest.fn().mockResolvedValue(undefined),
    run: jest.fn().mockResolvedValue({ changes: 0 }),
  };

  const noteRepo = {
    getNotes: overrides.getNotes ?? jest.fn().mockResolvedValue([]),
    getColdNotes: overrides.getColdNotes ?? jest.fn().mockResolvedValue([]),
  };

  const taskRepo = {
    getTasks: overrides.getTasks ?? jest.fn().mockResolvedValue([]),
    getColdTasks: overrides.getColdTasks ?? jest.fn().mockResolvedValue([]),
  };

  const database = {
    getAdapter: jest.fn().mockReturnValue(adapter),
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
  const socketPath = testSocketPath(`context-snapshot-${Date.now()}`);
  server = await createCLIServer({ socketPath });
  await server.ready();
});

afterEach(async () => {
  await server.close();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

// ─── GET /cli/context/snapshot ────────────────────────────────────────────────

describe('GET /cli/context/snapshot', () => {
  it('returns 401 without auth', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({ method: 'GET', url: '/cli/context/snapshot' });
    expect(res.statusCode).toBe(401);
  });

  it('returns 200 with basic snapshot structure', async () => {
    jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/context/snapshot',
      headers: { authorization: AUTH_HEADER },
    });

    if (res.statusCode !== 200) console.error('DEBUG 500 body:', res.body);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body).toHaveProperty('generatedAt');
    expect(body).toHaveProperty('window');
    expect(body).toHaveProperty('hot');
    expect(body).toHaveProperty('cold');
    expect(body).toHaveProperty('wings');
    expect(Array.isArray(body.hot)).toBe(true);
    expect(Array.isArray(body.cold)).toBe(true);
    expect(Array.isArray(body.wings)).toBe(true);
  });

  it('includes default window parameters', async () => {
    jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/context/snapshot',
      headers: { authorization: AUTH_HEADER },
    });

    const body = JSON.parse(res.body);
    expect(body.window).toEqual({ hotDays: 7, coldDays: 30 });
  });

  it('respects custom hot_days and cold_days query params', async () => {
    jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/context/snapshot?hot_days=14&cold_days=60',
      headers: { authorization: AUTH_HEADER },
    });

    const body = JSON.parse(res.body);
    expect(body.window).toEqual({ hotDays: 14, coldDays: 60 });
  });

  it('includes hot notes with momentum scores enriched from note repository', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW_MS);
    const events = [makeEvent('note-1', 'note.modified', H1)]; // weight=3, bucket=3 → score=9
    jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue(events);

    const note = makeNote('note-1', 'Hot Note', NOW_MS - H1);
    const { ctx } = buildMockContext({ getNotes: jest.fn().mockResolvedValue([note]) });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/context/snapshot',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.hot).toHaveLength(1);
    expect(body.hot[0]).toMatchObject({
      id: 'note-1',
      title: 'Hot Note',
      type: 'note',
      momentumScore: 9,
      editCount: 1,
      openCount: 0,
    });
  });

  it('includes task-specific fields (slug, stateName, stateColor) for hot tasks', async () => {
    const events = [makeEvent('task-1', 'task.modified', H1, 'task')];
    jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue(events);

    const task = makeTask('task-1', 'Hot Task', NOW_MS - H1);
    const { ctx } = buildMockContext({ getTasks: jest.fn().mockResolvedValue([task]) });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/context/snapshot',
      headers: { authorization: AUTH_HEADER },
    });

    const body = JSON.parse(res.body);
    expect(body.hot[0]).toMatchObject({
      id: 'task-1',
      type: 'task',
      slug: 'PROJ-abc',
      stateName: 'Doing',
      stateColor: '#3B82F6',
    });
  });

  it('calls getColdNotes and getColdTasks for cold items', async () => {
    jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const coldNote = makeNote('cold-note-1', 'Cold Note', NOW_MS - 40 * DAY);
    const coldTask = makeTask('cold-task-1', 'Cold Task', NOW_MS - 50 * DAY);

    const { ctx, noteRepo, taskRepo } = buildMockContext({
      getColdNotes: jest.fn().mockResolvedValue([coldNote]),
      getColdTasks: jest.fn().mockResolvedValue([coldTask]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/context/snapshot',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.cold).toHaveLength(2);
    expect(noteRepo.getColdNotes).toHaveBeenCalled();
    expect(taskRepo.getColdTasks).toHaveBeenCalled();
  });

  it('filters hot items by SD auth', async () => {
    const events = [
      makeEvent('note-allowed', 'note.modified', H1),
      makeEvent('note-other-sd', 'note.modified', H1),
    ];
    jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue(events);

    // Only note-allowed is in the authorized SD
    const allowedNote = makeNote('note-allowed', 'Allowed', NOW_MS - H1);
    const { ctx } = buildMockContext({
      getNotes: jest.fn().mockResolvedValue([allowedNote]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/context/snapshot',
      headers: { authorization: AUTH_HEADER },
    });

    const body = JSON.parse(res.body);
    // Only the note that the note repository returned (authorized) should appear
    expect(body.hot.every((item: { id: string }) => item.id === 'note-allowed')).toBe(true);
  });

  it('returns wings based on co-activity in event log', async () => {
    const events = [
      makeEvent('note-a', 'note.modified', H1),
      makeEvent('note-b', 'note.modified', H1),
    ];
    jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue(events);

    const noteA = makeNote('note-a', 'Note A', NOW_MS - H1);
    const noteB = makeNote('note-b', 'Note B', NOW_MS - H1);
    const { ctx } = buildMockContext({
      getNotes: jest.fn().mockResolvedValue([noteA, noteB]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/context/snapshot',
      headers: { authorization: AUTH_HEADER },
    });

    const body = JSON.parse(res.body);
    expect(body.wings.length).toBeGreaterThanOrEqual(1);
  });

  it('hot items are sorted by momentumScore descending', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW_MS);
    const events = [
      makeEvent('note-low', 'note.modified', 15 * DAY), // score=3
      makeEvent('note-high', 'note.modified', H1), // score=9
    ];
    jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue(events);

    const noteLow = makeNote('note-low', 'Low', NOW_MS - 15 * DAY);
    const noteHigh = makeNote('note-high', 'High', NOW_MS - H1);
    const { ctx } = buildMockContext({
      getNotes: jest.fn().mockResolvedValue([noteLow, noteHigh]),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/context/snapshot',
      headers: { authorization: AUTH_HEADER },
    });

    const body = JSON.parse(res.body);
    expect(body.hot[0]?.id).toBe('note-high');
    expect(body.hot[1]?.id).toBe('note-low');
  });

  it('respects limit query param for hot items', async () => {
    const events = [
      makeEvent('note-1', 'note.modified', H1),
      makeEvent('note-2', 'note.modified', 2 * H1),
      makeEvent('note-3', 'note.modified', 3 * H1),
    ];
    jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue(events);

    const notes = [
      makeNote('note-1', 'Note 1', NOW_MS - H1),
      makeNote('note-2', 'Note 2', NOW_MS - 2 * H1),
      makeNote('note-3', 'Note 3', NOW_MS - 3 * H1),
    ];
    const { ctx } = buildMockContext({ getNotes: jest.fn().mockResolvedValue(notes) });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/context/snapshot?limit=2',
      headers: { authorization: AUTH_HEADER },
    });

    const body = JSON.parse(res.body);
    expect(body.hot).toHaveLength(2);
  });
});
