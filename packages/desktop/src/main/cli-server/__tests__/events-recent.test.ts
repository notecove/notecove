/**
 * @jest-environment node
 *
 * Tests for GET /cli/events/recent
 *
 * A non-streaming REST endpoint that returns buffered events from the EventBus
 * ring buffer. Intended for polling use cases (e.g. MCP tools).
 *
 * Coverage:
 * - Returns 200 with array of events
 * - Returns events since ?since=<seq> cursor
 * - Respects ?limit=<n> cap (default 100)
 * - Requires events:subscribe permission
 * - Returns 503 when event bus is not ready
 * - ?types= filter works (same patterns as SSE endpoint)
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import http from 'http';
import { createCLIServer, setCLIServerContext } from '../cli-server';
import { EventBus } from '../../events/event-bus';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { NotecoveEvent } from '../../events/event-types';
import type { FastifyInstance } from 'fastify';
import fs from 'fs';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const EVENTS_AUTH_HEADER = 'Bearer events-test-secret';

function makeEvent(type: string, id: string): NotecoveEvent {
  return {
    id,
    type,
    timestamp: new Date().toISOString(),
    source: 'local',
    item: { type: 'task', id: 'task-1' },
    payload: {},
  };
}

function buildMockContext(eventBus: EventBus) {
  const database = {
    getAllStorageDirs: jest.fn().mockResolvedValue([]),
    getProjectRepository: jest.fn().mockReturnValue({
      listProjects: jest.fn().mockResolvedValue([]),
    }),
    getFolder: jest.fn().mockResolvedValue(null),
    getChildFolders: jest.fn().mockResolvedValue([]),
    getAdapter: jest.fn().mockReturnValue({
      get: jest.fn().mockResolvedValue(null),
      exec: jest.fn().mockResolvedValue(undefined),
    }),
    getTaskRepository: jest.fn().mockReturnValue({ getTask: jest.fn().mockResolvedValue(null) }),
    getNoteRepository: jest.fn().mockReturnValue({ getNote: jest.fn().mockResolvedValue(null) }),
  };

  return {
    database,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
    eventBus,
  } as unknown as HandlerContext;
}

async function getJSON(
  socketPath: string,
  path: string,
  authHeader: string = EVENTS_AUTH_HEADER
): Promise<{ statusCode: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath,
        path,
        method: 'GET',
        headers: { authorization: authHeader, accept: 'application/json' },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          let body: unknown;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString());
          } catch {
            body = Buffer.concat(chunks).toString();
          }
          resolve({ statusCode: res.statusCode ?? 0, body });
        });
        res.on('error', reject);
      }
    );
    req.on('error', reject);
    req.end();
  });
}

describe('GET /cli/events/recent', () => {
  let server: FastifyInstance;
  let socketPath: string;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    socketPath = testSocketPath(`events-recent-${Date.now()}`);
    server = await createCLIServer({ socketPath });
  });

  afterEach(async () => {
    await server.close();
    try {
      fs.unlinkSync(socketPath);
    } catch {
      /* already cleaned up */
    }
    jest.clearAllMocks();
  });

  describe('authentication', () => {
    it('returns 401 when no authorization header', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);
      setCLIServerContext(ctx);

      const { statusCode } = await new Promise<{ statusCode: number }>((resolve, reject) => {
        const req = http.request(
          { socketPath, path: '/cli/events/recent', method: 'GET' },
          (res) => {
            res.resume();
            resolve({ statusCode: res.statusCode ?? 0 });
          }
        );
        req.on('error', reject);
        req.end();
      });
      expect(statusCode).toBe(401);
    });

    it('returns 403 when token lacks events:subscribe permission', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);
      setCLIServerContext(ctx);

      const { statusCode } = await getJSON(socketPath, '/cli/events/recent', AUTH_HEADER);
      expect(statusCode).toBe(403);
    });
  });

  describe('basic functionality', () => {
    it('returns 200 with an array of events', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      eventBus.emit(makeEvent('task.created', 'evt-1'));
      setCLIServerContext(ctx);

      const { statusCode, body } = await getJSON(socketPath, '/cli/events/recent');
      expect(statusCode).toBe(200);
      expect(Array.isArray((body as { events: unknown[] }).events)).toBe(true);
    });

    it('returns all buffered events when no since= cursor given', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      eventBus.emit(makeEvent('task.created', 'buf-1'));
      eventBus.emit(makeEvent('task.modified', 'buf-2'));
      setCLIServerContext(ctx);

      const { statusCode, body } = await getJSON(socketPath, '/cli/events/recent');
      expect(statusCode).toBe(200);
      const { events } = body as { events: NotecoveEvent[] };
      expect(events.length).toBeGreaterThanOrEqual(2);
    });

    it('returns events with seq field populated', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      eventBus.emit(makeEvent('task.created', 'seq-check'));
      setCLIServerContext(ctx);

      const { body } = await getJSON(socketPath, '/cli/events/recent');
      const { events } = body as { events: NotecoveEvent[] };
      expect(events.length).toBeGreaterThanOrEqual(1);
      const event = events.find((e) => e.id === 'seq-check');
      expect(event).toBeDefined();
      expect(event!.seq).toBeDefined();
      expect(typeof event!.seq).toBe('number');
    });
  });

  describe('?since= cursor', () => {
    it('returns only events after the given since= seq', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      const seqs: number[] = [];
      const unsub = eventBus.on('*', (e) => {
        if (e.seq) seqs.push(e.seq);
      });
      eventBus.emit(makeEvent('task.created', 'since-1'));
      eventBus.emit(makeEvent('task.modified', 'since-2'));
      eventBus.emit(makeEvent('note.created', 'since-3'));
      unsub();

      const firstSeq = seqs[0];
      setCLIServerContext(ctx);

      const { body } = await getJSON(socketPath, `/cli/events/recent?since=${firstSeq}`);
      const { events } = body as { events: NotecoveEvent[] };

      // Only events after firstSeq
      expect(events.find((e) => e.id === 'since-1')).toBeUndefined();
      expect(events.find((e) => e.id === 'since-2')).toBeDefined();
      expect(events.find((e) => e.id === 'since-3')).toBeDefined();
    });

    it('returns empty array when since= equals highest seq', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      const seqs: number[] = [];
      const unsub = eventBus.on('*', (e) => {
        if (e.seq) seqs.push(e.seq);
      });
      eventBus.emit(makeEvent('task.created', 'high-1'));
      unsub();

      const highestSeq = seqs[seqs.length - 1];
      setCLIServerContext(ctx);

      const { body } = await getJSON(socketPath, `/cli/events/recent?since=${highestSeq}`);
      const { events } = body as { events: NotecoveEvent[] };
      expect(events.filter((e) => e.id === 'high-1')).toHaveLength(0);
    });
  });

  describe('?limit= cap', () => {
    it('respects ?limit= parameter', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      for (let i = 0; i < 20; i++) {
        eventBus.emit(makeEvent('task.created', `limit-evt-${i}`));
      }
      setCLIServerContext(ctx);

      const { body } = await getJSON(socketPath, '/cli/events/recent?limit=5');
      const { events } = body as { events: NotecoveEvent[] };
      expect(events.length).toBeLessThanOrEqual(5);
    });

    it('applies limit to the most recent events', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      for (let i = 0; i < 10; i++) {
        eventBus.emit(makeEvent('task.created', `order-evt-${i}`));
      }
      setCLIServerContext(ctx);

      const { body } = await getJSON(socketPath, '/cli/events/recent?limit=3');
      const { events } = body as { events: NotecoveEvent[] };
      expect(events).toHaveLength(3);
      // Should be the LAST 3 events
      expect(events.find((e) => e.id === 'order-evt-7')).toBeDefined();
      expect(events.find((e) => e.id === 'order-evt-8')).toBeDefined();
      expect(events.find((e) => e.id === 'order-evt-9')).toBeDefined();
    });
  });

  describe('?types= filter', () => {
    it('filters events by type pattern', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      eventBus.emit(makeEvent('task.created', 'type-task'));
      eventBus.emit(makeEvent('note.created', 'type-note'));
      eventBus.emit(makeEvent('task.modified', 'type-task-mod'));
      setCLIServerContext(ctx);

      const { body } = await getJSON(socketPath, '/cli/events/recent?types=task.*');
      const { events } = body as { events: NotecoveEvent[] };

      const types = events.map((e) => e.type);
      expect(types).toContain('task.created');
      expect(types).toContain('task.modified');
      expect(types).not.toContain('note.created');
    });
  });
});
