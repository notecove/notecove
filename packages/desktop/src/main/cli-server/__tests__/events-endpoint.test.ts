/**
 * @jest-environment node
 *
 * Tests for GET /cli/events SSE endpoint.
 *
 * Covers:
 * - 401 when no authorization header
 * - 403 when token lacks events:subscribe permission
 * - 200 + SSE headers when token has events:subscribe
 * - Connection upgrades to text/event-stream
 * - ?types= filter: only matching event type patterns accepted
 * - Event delivery via real Unix socket connection
 *
 * Note: events-test-secret is a second hardcoded test token (in addition to
 * test-secret) that adds events:subscribe = true to the scope.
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

// test-secret is the standard test token — projects/notes/sdAdmin but NO events permission
const AUTH_HEADER = 'Bearer test-secret';
// events-test-secret is a hardcoded test token with events:subscribe = true
const EVENTS_AUTH_HEADER = 'Bearer events-test-secret';

function makeEvent(type: string, overrides: Partial<NotecoveEvent> = {}): NotecoveEvent {
  return {
    id: `evt-${Date.now()}`,
    type,
    timestamp: new Date().toISOString(),
    source: 'local',
    item: { type: 'task', id: 'task-1' },
    payload: {},
    ...overrides,
  };
}

function buildMockContext(eventBus?: EventBus) {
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
  };

  const ctx = {
    database,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
    eventBus: eventBus ?? new EventBus(),
  } as unknown as HandlerContext;

  return { ctx, database };
}

/**
 * Open an SSE connection and return:
 *  - `body`: resolves with the full collected body after `timeoutMs`
 *  - `ready`: resolves when the server sends the ': connected' sentinel,
 *             indicating the event subscription is active and events won't be missed.
 *
 * Always `await ready` before emitting events in tests to avoid the race
 * where the event fires before the handler has subscribed to the EventBus.
 */
function openSSE(
  socketPath: string,
  path: string,
  authHeader: string,
  timeoutMs = 200
): { body: Promise<string>; ready: Promise<void> } {
  let readyResolve!: () => void;
  const ready = new Promise<void>((res) => {
    readyResolve = res;
  });

  const chunks: Buffer[] = [];
  let accumulated = '';
  let sentinelSeen = false;

  const body = new Promise<string>((resolve, reject) => {
    // The collection window starts once the stream is connected, not at request time: under
    // load, connecting can take longer than the window, which would close the request before
    // `ready` ever resolved and hang the test. The fallback bounds a connection that never comes.
    let timer: NodeJS.Timeout | undefined;
    const finish = (): void => {
      clearTimeout(timer);
      req.destroy();
      resolve(Buffer.concat(chunks).toString());
    };
    const req = http.request(
      {
        socketPath,
        path,
        method: 'GET',
        headers: { authorization: authHeader, accept: 'text/event-stream' },
      },
      (res) => {
        res.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          if (!sentinelSeen) {
            accumulated += chunk.toString();
            if (accumulated.includes(': connected')) {
              sentinelSeen = true;
              clearTimeout(timer);
              timer = setTimeout(finish, timeoutMs);
              readyResolve();
            }
          }
        });
        res.on('end', () => resolve(Buffer.concat(chunks).toString()));
        res.on('error', reject);
      }
    );
    req.on('error', reject);
    req.end();

    timer = setTimeout(() => {
      readyResolve(); // fail on the assertions rather than hang
      finish();
    }, 10_000);
  });

  return { body, ready };
}

/**
 * Fetch just the response status + headers from the SSE endpoint (no body).
 */
async function getSSEResponse(
  socketPath: string,
  path: string,
  authHeader?: string
): Promise<{ statusCode: number; headers: Record<string, string | string[] | undefined> }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath,
        path,
        method: 'GET',
        headers: authHeader
          ? { authorization: authHeader, accept: 'text/event-stream' }
          : { accept: 'text/event-stream' },
      },
      (res) => {
        // Consume and discard the body so the socket drains
        res.resume();
        resolve({
          statusCode: res.statusCode ?? 0,
          headers: res.headers as Record<string, string | string[] | undefined>,
        });
        req.destroy();
      }
    );
    req.on('error', reject);
    req.end();
  });
}

/**
 * Fetch status + parsed JSON body from an endpoint expected to end the response immediately
 * (e.g. a 401/403 denial), rather than keep the connection open as an SSE stream.
 */
async function getJsonErrorResponse(
  socketPath: string,
  path: string,
  authHeader?: string
): Promise<{ statusCode: number; body: { error?: string } }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath,
        path,
        method: 'GET',
        headers: authHeader
          ? { authorization: authHeader, accept: 'text/event-stream' }
          : { accept: 'text/event-stream' },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString();
          resolve({
            statusCode: res.statusCode ?? 0,
            body: raw ? (JSON.parse(raw) as { error?: string }) : {},
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

describe('GET /cli/events — SSE endpoint', () => {
  let server: FastifyInstance;
  let socketPath: string;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    socketPath = testSocketPath(`events-ep-${Date.now()}`);
    // createCLIServer both creates AND starts listening on the socket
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

  describe('authentication and authorization', () => {
    it('returns 401 when authorization header is missing', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const { statusCode } = await getSSEResponse(socketPath, '/cli/events');
      expect(statusCode).toBe(401);
    });

    it('returns 403 when token lacks events:subscribe permission', async () => {
      // test-secret does NOT include events:subscribe → should get 403
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const { statusCode } = await getSSEResponse(socketPath, '/cli/events', AUTH_HEADER);
      expect(statusCode).toBe(403);
    });

    it('403 error on /cli/events tells the user how to fix it', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const { statusCode, body } = await getJsonErrorResponse(
        socketPath,
        '/cli/events',
        AUTH_HEADER
      );
      expect(statusCode).toBe(403);
      expect(body.error).toMatch(/notecove init --events/);
    });

    it('403 error on /cli/events/recent tells the user how to fix it', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const { statusCode, body } = await getJsonErrorResponse(
        socketPath,
        '/cli/events/recent',
        AUTH_HEADER
      );
      expect(statusCode).toBe(403);
      expect(body.error).toMatch(/notecove init --events/);
    });
  });

  describe('SSE connection setup', () => {
    it('responds with 200 and SSE content-type when token has events:subscribe', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const { statusCode, headers } = await getSSEResponse(
        socketPath,
        '/cli/events',
        EVENTS_AUTH_HEADER
      );

      expect(statusCode).toBe(200);
      expect(String(headers['content-type'])).toMatch(/text\/event-stream/);
    });

    it('sets cache-control: no-cache for SSE connection', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const { statusCode, headers } = await getSSEResponse(
        socketPath,
        '/cli/events',
        EVENTS_AUTH_HEADER
      );

      expect(statusCode).toBe(200);
      expect(String(headers['cache-control'])).toMatch(/no-cache/);
    });

    it('accepts ?types= parameter without error', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const { statusCode } = await getSSEResponse(
        socketPath,
        '/cli/events?types=task.created,note.created',
        EVENTS_AUTH_HEADER
      );

      expect(statusCode).toBe(200);
    });
  });

  describe('event delivery', () => {
    it('delivers events from EventBus over the SSE stream', async () => {
      const eventBus = new EventBus();
      const { ctx } = buildMockContext(eventBus);
      setCLIServerContext(ctx);

      const { body, ready } = openSSE(socketPath, '/cli/events', EVENTS_AUTH_HEADER, 150);

      // Wait for ': connected' sentinel — guarantees subscription is active before emitting
      await ready;
      eventBus.emit(makeEvent('task.created', { id: 'evt-task-1' }));

      const bodyStr = await body;
      expect(bodyStr).toContain('data:');
      expect(bodyStr).toContain('task.created');
    });

    it('only delivers events matching the ?types= filter', async () => {
      const eventBus = new EventBus();
      const { ctx } = buildMockContext(eventBus);
      setCLIServerContext(ctx);

      const { body, ready } = openSSE(
        socketPath,
        '/cli/events?types=note.created',
        EVENTS_AUTH_HEADER,
        150
      );

      await ready;

      // Emit a task event (should NOT appear when filtered to note.created)
      eventBus.emit(makeEvent('task.created', { id: 'evt-task-2' }));
      // Emit a note event (SHOULD appear)
      eventBus.emit(makeEvent('note.created', { id: 'evt-note-1' }));

      const bodyStr = await body;
      expect(bodyStr).toContain('note.created');
      expect(bodyStr).not.toContain('task.created');
    });

    it('delivers wildcard-matched events when ?types=task.* is specified', async () => {
      const eventBus = new EventBus();
      const { ctx } = buildMockContext(eventBus);
      setCLIServerContext(ctx);

      const { body, ready } = openSSE(
        socketPath,
        '/cli/events?types=task.*',
        EVENTS_AUTH_HEADER,
        150
      );

      await ready;

      eventBus.emit(makeEvent('task.created', { id: 'evt-task-3' }));
      eventBus.emit(makeEvent('task.deleted', { id: 'evt-task-4' }));
      eventBus.emit(makeEvent('note.created', { id: 'evt-note-2' }));

      const bodyStr = await body;
      expect(bodyStr).toContain('task.created');
      expect(bodyStr).toContain('task.deleted');
      expect(bodyStr).not.toContain('note.created');
    });
  });
});
