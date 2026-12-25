/**
 * @jest-environment node
 *
 * RED tests for CLAU-df2: GET /cli/events?detail=full must enrich the snapshot with
 * sdEncrypted/sdLocked so the macOS companion's SpotlightEventSyncCoordinator can decide
 * whether an incoming note/task event is eligible for Spotlight indexing (per Plan
 * Questions 2, Q10) without a second round-trip to /cli/storage-dirs for every event.
 *
 * Uses a real Unix socket connection, same pattern as events-detail-param.test.ts.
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
import type { StorageDirCache } from '@notecove/shared';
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

function makeNoteCreatedEvent(noteId: string): NotecoveEvent {
  return {
    id: `evt-${noteId}`,
    type: 'note.created',
    timestamp: new Date().toISOString(),
    source: 'local',
    item: { type: 'note', id: noteId },
    payload: { sdId: 'sd-encrypted', folderId: null },
  };
}

function buildMockContext(
  eventBus: EventBus,
  opts: {
    sds?: StorageDirCache[];
    lockedIds?: string[];
    taskSdId?: string;
    noteSdId?: string;
  } = {}
) {
  const task = {
    id: 'task-1',
    title: 'Test Task',
    sdId: opts.taskSdId ?? 'sd-encrypted',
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

  const note = {
    id: 'note-1',
    sdId: opts.noteSdId ?? 'sd-encrypted',
    folderId: null,
    title: 'Test Note',
    deleted: false,
    pinned: false,
    created: 1000,
    modified: 1000,
    contentPreview: 'Test content',
  };

  const taskRepo = { getTask: jest.fn().mockResolvedValue(task) };
  const noteRepo = { getNote: jest.fn().mockResolvedValue(note) };

  const sds = opts.sds ?? [
    {
      id: 'sd-encrypted',
      name: 'Encrypted',
      path: '/path',
      uuid: null,
      created: 1000,
      isActive: false,
      encrypted: true,
    },
  ];
  const lockedIds = opts.lockedIds ?? [];

  const sdLifecycle = {
    isLocked: jest.fn((sdId: string) => lockedIds.includes(sdId)),
  };

  const database = {
    getAllStorageDirs: jest.fn().mockResolvedValue(sds),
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
    sdLifecycle,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
    eventBus,
  } as unknown as HandlerContext;

  return { ctx, taskRepo, noteRepo, sdLifecycle };
}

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
        headers: { authorization: EVENTS_AUTH_HEADER, accept: 'text/event-stream' },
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
      if (!connectedFired) connectedResolve();
      resolve(Buffer.concat(chunks).toString());
    }, timeoutMs);
  });

  return { body, connected };
}

describe('GET /cli/events?detail=full — SD encrypted/locked enrichment', () => {
  let server: FastifyInstance;
  let socketPath: string;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    socketPath = testSocketPath(`events-detail-sd-${Date.now()}`);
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

  it('includes sdEncrypted: true and sdLocked: true in a task snapshot when its SD is locked', async () => {
    const eventBus = new EventBus();
    const { ctx } = buildMockContext(eventBus, { lockedIds: ['sd-encrypted'] });
    setCLIServerContext(ctx);

    const { body: bodyPromise, connected } = openSSE(socketPath, '/cli/events?detail=full');
    await connected;
    eventBus.emit(makeTaskCreatedEvent('task-1'));

    const body = await bodyPromise;
    const dataLine = body.split('\n').find((l) => l.startsWith('data:'));
    expect(dataLine).toBeDefined();
    const event = JSON.parse(dataLine!.substring(5)) as {
      snapshot: { sdEncrypted?: boolean; sdLocked?: boolean };
    };
    expect(event.snapshot).toMatchObject({ sdEncrypted: true, sdLocked: true });
  });

  it('includes sdEncrypted: true and sdLocked: false in a note snapshot when its SD is unlocked', async () => {
    const eventBus = new EventBus();
    const { ctx } = buildMockContext(eventBus, { lockedIds: [] });
    setCLIServerContext(ctx);

    const { body: bodyPromise, connected } = openSSE(socketPath, '/cli/events?detail=full');
    await connected;
    eventBus.emit(makeNoteCreatedEvent('note-1'));

    const body = await bodyPromise;
    const dataLine = body.split('\n').find((l) => l.startsWith('data:'));
    expect(dataLine).toBeDefined();
    const event = JSON.parse(dataLine!.substring(5)) as {
      snapshot: { sdEncrypted?: boolean; sdLocked?: boolean };
    };
    expect(event.snapshot).toMatchObject({ sdEncrypted: true, sdLocked: false });
  });

  it('includes sdEncrypted: false, sdLocked: false for an item in a plaintext SD', async () => {
    const eventBus = new EventBus();
    const plainSd: StorageDirCache = {
      id: 'sd-plain',
      name: 'Plain',
      path: '/path',
      uuid: null,
      created: 1000,
      isActive: false,
      encrypted: false,
    };
    const { ctx } = buildMockContext(eventBus, {
      sds: [plainSd],
      taskSdId: 'sd-plain',
    });
    setCLIServerContext(ctx);

    const { body: bodyPromise, connected } = openSSE(socketPath, '/cli/events?detail=full');
    await connected;
    eventBus.emit(makeTaskCreatedEvent('task-1'));

    const body = await bodyPromise;
    const dataLine = body.split('\n').find((l) => l.startsWith('data:'));
    expect(dataLine).toBeDefined();
    const event = JSON.parse(dataLine!.substring(5)) as {
      snapshot: { sdEncrypted?: boolean; sdLocked?: boolean };
    };
    expect(event.snapshot).toMatchObject({ sdEncrypted: false, sdLocked: false });
  });
});
