/**
 * @jest-environment node
 *
 * Tests for the ?detail= query parameter on GET /cli/events.
 *
 * detail=minimal (default): event envelope only, no DB state fetch
 * detail=full: event envelope + current DB state snapshot in payload
 *
 * These tests use a real Unix socket connection to the CLI server.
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

function makeTaskCreatedEvent(taskId: string): NotecoveEvent {
  return {
    id: `evt-${taskId}`,
    type: 'task.created',
    timestamp: new Date().toISOString(),
    source: 'local',
    item: { type: 'task', id: taskId },
    payload: { title: 'Test Task', projectId: 'project-1', folderId: null },
  };
}

function buildMockContext(
  eventBus: EventBus,
  opts: {
    taskSnapshot?: Record<string, unknown> | null;
    noteSnapshot?: Record<string, unknown> | null;
  } = {}
) {
  const task = {
    id: 'task-1',
    title: 'Test Task',
    sdId: 'sd-1',
    projectId: 'project-1',
    folderId: null,
    stateId: 'state-todo',
    stateName: 'Todo',
    stateColor: '#gray',
    isTerminal: false,
    priority: 3,
    deleted: false,
    pinned: false,
    created: 1000,
    modified: 1000,
    contentPreview: 'Test content',
  };

  const taskRepo = {
    getTask: jest
      .fn()
      .mockResolvedValue(opts.taskSnapshot !== undefined ? opts.taskSnapshot : task),
  };

  const noteRepo = {
    getNote: jest
      .fn()
      .mockResolvedValue(opts.noteSnapshot !== undefined ? opts.noteSnapshot : null),
  };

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
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
  };

  const ctx = {
    database,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
    eventBus,
  } as unknown as HandlerContext;

  return { ctx, taskRepo, noteRepo };
}

/** Open an SSE connection and return both the final body and a `connected` promise.
 *
 * `connected` resolves when the server writes its `: connected` sentinel, which
 * the server sends after subscribing to the event bus. Tests must await `connected`
 * before emitting events to avoid the race where the event arrives before the
 * subscription is active (a 50ms fixed sleep is not reliable under load).
 */
function openSSE(
  socketPath: string,
  path: string,
  timeoutMs = 1000
): { body: Promise<string>; connected: Promise<void> } {
  let connectedResolve!: () => void;
  const connected = new Promise<void>((r) => {
    connectedResolve = r;
  });

  let connectedFired = false;

  const body = new Promise<string>((resolve) => {
    const chunks: Buffer[] = [];
    const req = http.request(
      {
        socketPath,
        path,
        method: 'GET',
        headers: {
          authorization: EVENTS_AUTH_HEADER,
          accept: 'text/event-stream',
        },
      },
      (res) => {
        res.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          if (!connectedFired && Buffer.concat(chunks).toString().includes(': connected')) {
            connectedFired = true;
            connectedResolve();
          }
        });
        res.on('end', () => resolve(Buffer.concat(chunks).toString()));
      }
    );
    req.on('error', () => resolve(Buffer.concat(chunks).toString()));
    req.end();
    setTimeout(() => {
      req.destroy();
      if (!connectedFired) connectedResolve(); // unblock tests even if sentinel never arrived
      resolve(Buffer.concat(chunks).toString());
    }, timeoutMs);
  });

  return { body, connected };
}

describe('GET /cli/events?detail=', () => {
  let server: FastifyInstance;
  let socketPath: string;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    socketPath = testSocketPath(`events-detail-${Date.now()}`);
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

  describe('detail=minimal (default)', () => {
    it('delivers event without fetching DB state', async () => {
      const eventBus = new EventBus();
      const { ctx, taskRepo } = buildMockContext(eventBus);
      setCLIServerContext(ctx);

      const { body: bodyPromise, connected } = openSSE(socketPath, '/cli/events');
      await connected;

      eventBus.emit(makeTaskCreatedEvent('task-1'));

      const body = await bodyPromise;
      const lines = body.split('\n').filter((l) => l.startsWith('data:'));
      expect(lines.length).toBeGreaterThan(0);

      // With minimal detail, taskRepo.getTask should NOT be called
      expect(taskRepo.getTask).not.toHaveBeenCalled();
    });

    it('does not include snapshot key in payload', async () => {
      const eventBus = new EventBus();
      const { ctx } = buildMockContext(eventBus);
      setCLIServerContext(ctx);

      const { body: bodyPromise, connected } = openSSE(socketPath, '/cli/events');
      await connected;

      eventBus.emit(makeTaskCreatedEvent('task-1'));

      const body = await bodyPromise;
      const dataLine = body.split('\n').find((l) => l.startsWith('data:'));
      if (!dataLine) return;

      const event = JSON.parse(dataLine.substring(5)) as Record<string, unknown>;
      expect(event).not.toHaveProperty('snapshot');
    });
  });

  describe('detail=full', () => {
    it('fetches DB state and includes snapshot in event payload', async () => {
      const eventBus = new EventBus();
      const { ctx, taskRepo } = buildMockContext(eventBus);
      setCLIServerContext(ctx);

      const { body: bodyPromise, connected } = openSSE(socketPath, '/cli/events?detail=full');
      await connected;

      eventBus.emit(makeTaskCreatedEvent('task-1'));

      const body = await bodyPromise;
      const dataLine = body.split('\n').find((l) => l.startsWith('data:'));
      expect(dataLine).toBeDefined();

      const event = JSON.parse(dataLine!.substring(5)) as Record<string, unknown>;
      // With detail=full, the event should have a snapshot field
      expect(event).toHaveProperty('snapshot');
      // And taskRepo.getTask should have been called with the task ID from item
      expect(taskRepo.getTask).toHaveBeenCalledWith('task-1');
    });

    it('snapshot contains current DB state of the entity', async () => {
      const eventBus = new EventBus();
      const taskSnapshot = {
        id: 'task-1',
        title: 'Current Title',
        projectId: 'project-1',
        stateId: 'state-done',
        stateName: 'Done',
      };
      const { ctx } = buildMockContext(eventBus, { taskSnapshot });
      setCLIServerContext(ctx);

      const { body: bodyPromise, connected } = openSSE(socketPath, '/cli/events?detail=full');
      await connected;

      eventBus.emit(makeTaskCreatedEvent('task-1'));

      const body = await bodyPromise;
      const dataLine = body.split('\n').find((l) => l.startsWith('data:'));
      expect(dataLine).toBeDefined();

      const event = JSON.parse(dataLine!.substring(5)) as { snapshot?: Record<string, unknown> };
      expect(event.snapshot).toMatchObject({
        id: 'task-1',
        title: 'Current Title',
        stateId: 'state-done',
      });
    });

    it('includes null snapshot when entity not found in DB', async () => {
      const eventBus = new EventBus();
      const { ctx } = buildMockContext(eventBus, { taskSnapshot: null });
      setCLIServerContext(ctx);

      const { body: bodyPromise, connected } = openSSE(socketPath, '/cli/events?detail=full');
      await connected;

      eventBus.emit(makeTaskCreatedEvent('task-not-found'));

      const body = await bodyPromise;
      const dataLine = body.split('\n').find((l) => l.startsWith('data:'));
      expect(dataLine).toBeDefined();

      const event = JSON.parse(dataLine!.substring(5)) as { snapshot?: unknown };
      expect(event).toHaveProperty('snapshot', null);
    });
  });

  describe('invalid detail value', () => {
    it('returns 400 for unrecognized detail value', async () => {
      const eventBus = new EventBus();
      const { ctx } = buildMockContext(eventBus);
      setCLIServerContext(ctx);

      const response = await new Promise<{ statusCode: number }>((resolve) => {
        const req = http.request(
          {
            socketPath,
            path: '/cli/events?detail=invalid',
            method: 'GET',
            headers: { authorization: EVENTS_AUTH_HEADER },
          },
          (res) => {
            res.resume();
            resolve({ statusCode: res.statusCode ?? 0 });
            req.destroy();
          }
        );
        req.on('error', () => resolve({ statusCode: 0 }));
        req.end();
      });

      expect(response.statusCode).toBe(400);
    });
  });
});
