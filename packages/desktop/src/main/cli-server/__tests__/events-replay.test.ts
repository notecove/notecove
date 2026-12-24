/**
 * @jest-environment node
 *
 * Tests for SSE Last-Event-ID replay on GET /cli/events.
 *
 * When a client reconnects with a Last-Event-ID header, the server replays
 * all buffered events whose sequence number is greater than the given cursor.
 *
 * SSE id: field uses the event sequence number (not the event UUID) so the
 * client can resume from the exact position after a brief disconnection.
 *
 * Coverage:
 * - SSE id: field contains seq number (monotonic integer), not event UUID
 * - Sequence numbers are monotonically increasing across events
 * - Last-Event-ID triggers replay of buffered events after that seq
 * - Replay respects ?types= filter
 * - No replay when Last-Event-ID is absent
 * - No replay when Last-Event-ID equals highest buffered seq (no new events)
 * - Replayed events arrive before new live events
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

/**
 * Connect to SSE endpoint, optionally with Last-Event-ID header.
 *
 * Returns a `{ connected, body }` object:
 * - `connected` resolves when the server sends the `: connected` sentinel comment,
 *   meaning replay is done and the EventBus subscription is active.
 * - `body` resolves with the full raw body string after `timeoutMs`.
 *
 * Usage:
 *   const { connected, body: bodyPromise } = connectSSE(socketPath, path);
 *   await connected;                              // subscription is live
 *   eventBus.emit(makeEvent('task.created', …)); // won't be missed
 *   const body = await bodyPromise;
 */
function connectSSE(
  socketPath: string,
  path: string,
  opts: {
    authHeader?: string;
    lastEventId?: string;
    timeoutMs?: number;
  } = {}
): { connected: Promise<void>; body: Promise<string> } {
  const { authHeader = EVENTS_AUTH_HEADER, lastEventId, timeoutMs = 400 } = opts;

  let resolveConnected!: () => void;
  const connected = new Promise<void>((r) => {
    resolveConnected = r;
  });

  const body = new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let connectedSeen = false;
    const headers: Record<string, string> = {
      authorization: authHeader,
      accept: 'text/event-stream',
    };
    if (lastEventId !== undefined) {
      headers['Last-Event-ID'] = lastEventId;
    }
    const req = http.request({ socketPath, path, method: 'GET', headers }, (res) => {
      res.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        // Check for the `: connected` sentinel in the accumulated data
        if (!connectedSeen) {
          const so_far = Buffer.concat(chunks).toString();
          if (so_far.includes(': connected')) {
            connectedSeen = true;
            resolveConnected();
          }
        }
      });
      res.on('end', () => {
        resolveConnected(); // ensure connected resolves even if sentinel missing
        resolve(Buffer.concat(chunks).toString());
      });
      res.on('error', reject);
    });
    req.on('error', (err) => {
      resolveConnected();
      reject(err);
    });
    req.end();

    setTimeout(() => {
      resolveConnected(); // ensure connected resolves on timeout
      req.destroy();
      resolve(Buffer.concat(chunks).toString());
    }, timeoutMs);
  });

  return { connected, body };
}

/** Parse SSE fields from raw body. Returns array of { id, data } objects */
function parseSSEEvents(body: string): Array<{ id?: string; data?: string }> {
  const events: Array<{ id?: string; data?: string }> = [];
  const blocks = body.split('\n\n').filter((b) => b.trim());
  for (const block of blocks) {
    const event: { id?: string; data?: string } = {};
    for (const line of block.split('\n')) {
      if (line.startsWith('id: ')) event.id = line.slice(4);
      if (line.startsWith('data: ')) event.data = line.slice(6);
    }
    if (event.id !== undefined || event.data !== undefined) {
      events.push(event);
    }
  }
  return events;
}

describe('GET /cli/events — SSE sequence numbers and replay', () => {
  let server: FastifyInstance;
  let socketPath: string;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    socketPath = testSocketPath(`events-replay-${Date.now()}`);
    server = await createCLIServer({ socketPath });
  });

  afterEach(async () => {
    await server.close();
    try {
      fs.unlinkSync(socketPath);
    } catch {
      // already cleaned up
    }
    jest.clearAllMocks();
  });

  describe('SSE id: field uses sequence numbers', () => {
    it('SSE id: field is a numeric sequence number, not the event UUID', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);
      setCLIServerContext(ctx);

      const { connected, body: bodyPromise } = connectSSE(socketPath, '/cli/events', {
        timeoutMs: 1500,
      });
      await connected;

      eventBus.emit(makeEvent('task.created', 'my-unique-uuid-abc'));

      const body = await bodyPromise;
      const events = parseSSEEvents(body);
      expect(events).toHaveLength(1);

      // id: should be a number, not the UUID
      expect(events[0]!.id).toMatch(/^\d+$/);
      expect(events[0]!.id).not.toBe('my-unique-uuid-abc');
    });

    it('sequence numbers are monotonically increasing across events', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);
      setCLIServerContext(ctx);

      const { connected, body: bodyPromise } = connectSSE(socketPath, '/cli/events', {
        timeoutMs: 1500,
      });
      await connected;

      eventBus.emit(makeEvent('task.created', 'evt-1'));
      eventBus.emit(makeEvent('task.modified', 'evt-2'));
      eventBus.emit(makeEvent('note.created', 'evt-3'));

      const body = await bodyPromise;
      const events = parseSSEEvents(body);
      expect(events).toHaveLength(3);

      const seqs = events.map((e) => parseInt(e.id ?? '0', 10));
      expect(seqs[1]!).toBeGreaterThan(seqs[0]!);
      expect(seqs[2]!).toBeGreaterThan(seqs[1]!);
    });

    it('event data JSON contains seq field matching the SSE id:', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);
      setCLIServerContext(ctx);

      const { connected, body: bodyPromise } = connectSSE(socketPath, '/cli/events', {
        timeoutMs: 1500,
      });
      await connected;

      eventBus.emit(makeEvent('task.created', 'evt-seq-check'));

      const body = await bodyPromise;
      const events = parseSSEEvents(body);
      expect(events).toHaveLength(1);

      const parsed = JSON.parse(events[0]!.data ?? '{}');
      expect(parsed.seq).toBeDefined();
      expect(String(parsed.seq)).toBe(events[0]!.id);
    });
  });

  describe('Last-Event-ID replay', () => {
    it('does not replay when Last-Event-ID header is absent', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      // Pre-emit events before client connects (these get buffered)
      eventBus.emit(makeEvent('task.created', 'pre-evt-1'));
      eventBus.emit(makeEvent('task.modified', 'pre-evt-2'));

      setCLIServerContext(ctx);

      // Connect without Last-Event-ID — should NOT receive the pre-emitted events
      const { connected, body: bodyPromise } = connectSSE(socketPath, '/cli/events', {
        timeoutMs: 1500,
      });
      await connected;

      // Emit a live event after connection
      eventBus.emit(makeEvent('note.created', 'live-evt-1'));

      const body = await bodyPromise;
      const events = parseSSEEvents(body);

      // Only the live event arrives
      expect(events).toHaveLength(1);
      const types = events.map((e) => JSON.parse(e.data ?? '{}').type);
      expect(types).toContain('note.created');
      expect(types).not.toContain('task.created');
      expect(types).not.toContain('task.modified');
    });

    it('replays buffered events after Last-Event-ID on reconnect', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      // Pre-emit 3 events to build up a buffer with known seq numbers
      const collected: number[] = [];
      const unsub = eventBus.on('*', (e) => {
        if (e.seq !== undefined) collected.push(e.seq);
      });

      eventBus.emit(makeEvent('task.created', 'pre-1'));
      eventBus.emit(makeEvent('task.modified', 'pre-2'));
      eventBus.emit(makeEvent('note.created', 'pre-3'));
      unsub();

      expect(collected).toHaveLength(3);
      const firstSeq = collected[0]; // seq of the first pre-emitted event

      setCLIServerContext(ctx);

      // Connect with Last-Event-ID = firstSeq (should replay events after firstSeq)
      // Replay tests: buffered events are sent synchronously on connect, no live wait needed.
      const { body: bodyPromise } = connectSSE(socketPath, '/cli/events', {
        lastEventId: String(firstSeq),
        timeoutMs: 1500,
      });

      const body = await bodyPromise;
      const events = parseSSEEvents(body);

      // Should have received 2 replayed events (pre-2 and pre-3, since pre-1 = firstSeq)
      expect(events.length).toBeGreaterThanOrEqual(2);
      const types = events.map((e) => JSON.parse(e.data ?? '{}').type);
      expect(types).toContain('task.modified');
      expect(types).toContain('note.created');
      // pre-1 / task.created should NOT be in replayed events (it was at firstSeq, not after)
      expect(types).not.toContain('task.created');
    });

    it('replays with Last-Event-ID=0 replays all buffered events', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      eventBus.emit(makeEvent('task.created', 'buf-1'));
      eventBus.emit(makeEvent('task.modified', 'buf-2'));

      setCLIServerContext(ctx);

      const { body: bodyPromise } = connectSSE(socketPath, '/cli/events', {
        lastEventId: '0',
        timeoutMs: 1500,
      });

      const body = await bodyPromise;
      const events = parseSSEEvents(body);

      expect(events.length).toBeGreaterThanOrEqual(2);
      const types = events.map((e) => JSON.parse(e.data ?? '{}').type);
      expect(types).toContain('task.created');
      expect(types).toContain('task.modified');
    });

    it('no events replayed when Last-Event-ID equals highest buffered seq', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      const collected: number[] = [];
      const unsub = eventBus.on('*', (e) => {
        if (e.seq !== undefined) collected.push(e.seq);
      });

      eventBus.emit(makeEvent('task.created', 'last-1'));
      eventBus.emit(makeEvent('task.modified', 'last-2'));
      unsub();

      const highestSeq = collected[collected.length - 1] ?? 0;
      setCLIServerContext(ctx);

      const { body: bodyPromise } = connectSSE(socketPath, '/cli/events', {
        lastEventId: String(highestSeq),
        timeoutMs: 1500,
      });

      const body = await bodyPromise;
      const events = parseSSEEvents(body);
      // No buffered events should be replayed
      expect(events).toHaveLength(0);
    });

    it('replay respects ?types= filter', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      eventBus.emit(makeEvent('task.created', 'filter-1'));
      eventBus.emit(makeEvent('note.created', 'filter-2'));
      eventBus.emit(makeEvent('task.modified', 'filter-3'));

      setCLIServerContext(ctx);

      // Connect with Last-Event-ID=0 (replay all) but filter to task.* only
      const { body: bodyPromise } = connectSSE(socketPath, '/cli/events?types=task.*', {
        lastEventId: '0',
        timeoutMs: 1500,
      });

      const body = await bodyPromise;
      const events = parseSSEEvents(body);

      const types = events.map((e) => JSON.parse(e.data ?? '{}').type);
      expect(types).toContain('task.created');
      expect(types).toContain('task.modified');
      expect(types).not.toContain('note.created');
    });

    it('replayed events arrive before new live events', async () => {
      const eventBus = new EventBus();
      const ctx = buildMockContext(eventBus);

      const collected: number[] = [];
      const unsub = eventBus.on('*', (e) => {
        if (e.seq !== undefined) collected.push(e.seq);
      });
      eventBus.emit(makeEvent('task.created', 'order-1'));
      unsub();

      const firstSeq = collected[0] ?? 1;
      setCLIServerContext(ctx);

      const { connected, body: bodyPromise } = connectSSE(socketPath, '/cli/events', {
        lastEventId: String(firstSeq - 1), // replay from before order-1
        timeoutMs: 400,
      });
      await connected;

      // Emit a live event after connecting
      eventBus.emit(makeEvent('note.created', 'order-live'));

      const body = await bodyPromise;
      const events = parseSSEEvents(body);

      expect(events.length).toBeGreaterThanOrEqual(2);
      const types = events.map((e) => JSON.parse(e.data ?? '{}').type);
      // Replayed task.created should come before live note.created
      const taskIdx = types.indexOf('task.created');
      const noteIdx = types.indexOf('note.created');
      expect(taskIdx).toBeGreaterThanOrEqual(0);
      expect(noteIdx).toBeGreaterThan(taskIdx);
    });
  });
});
