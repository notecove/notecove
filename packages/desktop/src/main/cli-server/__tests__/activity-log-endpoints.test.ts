/**
 * @jest-environment node
 *
 * Tests for activity-log CLI HTTP endpoints:
 *   GET  /cli/activity-log/search  — query persisted events
 *   GET  /cli/activity-log/stats   — return EventLogStats
 *   POST /cli/activity-log/purge   — delete events before a timestamp
 *
 * All endpoints require authentication (Bearer token).
 * search and stats are read-only (GET). purge is mutating (POST) and must
 * appear in the CLI endpoint registry.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import type { NotecoveEvent } from '../../events/event-types';
import { EventLogRepository, type EventLogStats } from '../../database/event-log-repository';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

// ─── Fixture factories ────────────────────────────────────────────────────────

function makeEvent(
  overrides: Partial<NotecoveEvent> & Pick<NotecoveEvent, 'id' | 'type'>
): NotecoveEvent {
  return {
    source: 'local',
    timestamp: new Date().toISOString(),
    item: { type: 'note', id: 'note-1' },
    payload: {},
    ...overrides,
  };
}

function makeStats(overrides: Partial<EventLogStats> = {}): EventLogStats {
  return {
    totalCount: 0,
    byType: {},
    oldestTimestampMs: null,
    newestTimestampMs: null,
    ...overrides,
  };
}

// ─── Mock context builder ─────────────────────────────────────────────────────

function buildMockContext() {
  const adapter = {
    get: jest.fn().mockResolvedValue(null),
    all: jest.fn().mockResolvedValue([]),
    exec: jest.fn().mockResolvedValue(undefined),
    run: jest.fn().mockResolvedValue({ changes: 0 }),
  };

  const database = {
    getAdapter: jest.fn().mockReturnValue(adapter),
    getNoteRepository: jest.fn().mockReturnValue({ getNote: jest.fn().mockResolvedValue(null) }),
    getTaskRepository: jest.fn().mockReturnValue({ getTask: jest.fn().mockResolvedValue(null) }),
  };

  const ctx = {
    database,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx };
}

// ─── Shared server lifecycle ──────────────────────────────────────────────────

let server: FastifyInstance;

beforeEach(async () => {
  process.env['NODE_ENV'] = 'test';
  const socketPath = testSocketPath(`activity-log-${Date.now()}`);
  server = await createCLIServer({ socketPath });
  await server.ready();
});

afterEach(async () => {
  await server.close();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

// ─── GET /cli/activity-log/search ────────────────────────────────────────────

describe('GET /cli/activity-log/search', () => {
  it('returns 401 without auth', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/activity-log/search',
    });

    expect(res.statusCode).toBe(401);
  });

  it('returns 200 with empty events array when no events exist', async () => {
    const spy = jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/activity-log/search',
      headers: { authorization: AUTH_HEADER },
    });

    spy.mockRestore();
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { events: NotecoveEvent[] };
    expect(Array.isArray(body.events)).toBe(true);
    expect(body.events).toHaveLength(0);
  });

  it('returns persisted events', async () => {
    const events = [
      makeEvent({ id: 'evt-1', type: 'note.created' }),
      makeEvent({ id: 'evt-2', type: 'task.created', item: { type: 'task', id: 'task-1' } }),
    ];
    const spy = jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue(events);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/activity-log/search',
      headers: { authorization: AUTH_HEADER },
    });

    spy.mockRestore();
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { events: NotecoveEvent[] };
    expect(body.events).toHaveLength(2);
    expect(body.events[0]).toMatchObject({ id: 'evt-1', type: 'note.created' });
  });

  it('passes limit query param to repository', async () => {
    const spy = jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    await server.inject({
      method: 'GET',
      url: '/cli/activity-log/search?limit=5',
      headers: { authorization: AUTH_HEADER },
    });

    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ limit: 5 }));
  });

  it('passes type query param to repository', async () => {
    const spy = jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    await server.inject({
      method: 'GET',
      url: '/cli/activity-log/search?type=note.opened',
      headers: { authorization: AUTH_HEADER },
    });

    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ type: 'note.opened' }));
  });

  it('passes typePattern query param to repository', async () => {
    const spy = jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    await server.inject({
      method: 'GET',
      url: '/cli/activity-log/search?typePattern=note.*',
      headers: { authorization: AUTH_HEADER },
    });

    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ typePattern: 'note.*' }));
  });

  it('passes itemType query param to repository', async () => {
    const spy = jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    await server.inject({
      method: 'GET',
      url: '/cli/activity-log/search?itemType=note',
      headers: { authorization: AUTH_HEADER },
    });

    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ itemType: 'note' }));
  });

  it('passes itemId query param to repository', async () => {
    const spy = jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    await server.inject({
      method: 'GET',
      url: '/cli/activity-log/search?itemId=note-abc',
      headers: { authorization: AUTH_HEADER },
    });

    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ itemId: 'note-abc' }));
  });

  it('passes since timestamp query param to repository', async () => {
    const spy = jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const since = Date.now() - 86400000;

    await server.inject({
      method: 'GET',
      url: `/cli/activity-log/search?since=${since}`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ since }));
  });

  it('passes source query param to repository', async () => {
    const spy = jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    await server.inject({
      method: 'GET',
      url: '/cli/activity-log/search?source=local',
      headers: { authorization: AUTH_HEADER },
    });

    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ source: 'local' }));
  });

  it('applies default limit when not specified', async () => {
    const spy = jest.spyOn(EventLogRepository.prototype, 'query').mockResolvedValue([]);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    await server.inject({
      method: 'GET',
      url: '/cli/activity-log/search',
      headers: { authorization: AUTH_HEADER },
    });

    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ limit: expect.any(Number) }));
  });
});

// ─── GET /cli/activity-log/stats ─────────────────────────────────────────────

describe('GET /cli/activity-log/stats', () => {
  it('returns 401 without auth', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/activity-log/stats',
    });

    expect(res.statusCode).toBe(401);
  });

  it('returns 200 with stats', async () => {
    const stats = makeStats({ totalCount: 42, byType: { 'note.opened': 10, 'task.created': 32 } });
    const spy = jest.spyOn(EventLogRepository.prototype, 'getStats').mockResolvedValue(stats);
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/activity-log/stats',
      headers: { authorization: AUTH_HEADER },
    });

    spy.mockRestore();
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as EventLogStats;
    expect(body.totalCount).toBe(42);
    expect(body.byType).toEqual({ 'note.opened': 10, 'task.created': 32 });
  });

  it('returns zero stats when log is empty', async () => {
    const spy = jest.spyOn(EventLogRepository.prototype, 'getStats').mockResolvedValue(makeStats());
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/activity-log/stats',
      headers: { authorization: AUTH_HEADER },
    });

    spy.mockRestore();
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as EventLogStats;
    expect(body.totalCount).toBe(0);
    expect(body.byType).toEqual({});
  });
});

// ─── POST /cli/activity-log/purge ────────────────────────────────────────────

describe('POST /cli/activity-log/purge', () => {
  it('returns 401 without auth', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/activity-log/purge',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ before: Date.now() }),
    });

    expect(res.statusCode).toBe(401);
  });

  it('returns 200 with deleted count', async () => {
    const spy = jest
      .spyOn(EventLogRepository.prototype, 'purgeBefore')
      .mockResolvedValue({ deleted: 17 });
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const before = Date.now() - 7 * 24 * 3600 * 1000;

    const res = await server.inject({
      method: 'POST',
      url: '/cli/activity-log/purge',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ before }),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { deleted: number };
    expect(body.deleted).toBe(17);
    expect(spy).toHaveBeenCalledWith(before);
  });

  it('returns 400 when before field is missing', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/activity-log/purge',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });

    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when before is not a number', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/activity-log/purge',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ before: 'not-a-number' }),
    });

    expect(res.statusCode).toBe(400);
  });

  it('returns deleted: 0 when nothing is old enough', async () => {
    const spy = jest
      .spyOn(EventLogRepository.prototype, 'purgeBefore')
      .mockResolvedValue({ deleted: 0 });
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/activity-log/purge',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ before: 1000 }),
    });

    spy.mockRestore();
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { deleted: number };
    expect(body.deleted).toBe(0);
  });
});
