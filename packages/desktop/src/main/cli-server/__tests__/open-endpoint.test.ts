/**
 * @jest-environment node
 *
 * Tests for POST /cli/open type-checking and taskId routing.
 *
 * Covers:
 * - noteOnly: true rejects task IDs with 422
 * - noteOnly: true passes for note IDs
 * - Without noteOnly: task IDs open in task detail view (createWindowFn called with taskId)
 * - taskId body field opens task in task detail view
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0', focus: jest.fn() },
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'note-abc123';
const TASK_ID = 'task-xyz789';

function makeNote(id = NOTE_ID) {
  return {
    id,
    title: 'Test Note',
    sdId: 'sd-1',
    folderId: 'folder-1',
    created: 1000,
    modified: 1000,
    deleted: false,
    pinned: false,
    contentPreview: '',
    contentText: '',
  };
}

function makeTask(id = TASK_ID) {
  return {
    id,
    title: 'Test Task',
    sdId: 'sd-1',
    projectId: 'proj-1',
    folderId: 'folder-1',
    created: 1000,
    modified: 1000,
    deleted: false,
  };
}

function buildMockContext(
  overrides: {
    noteExists?: boolean;
    taskExists?: boolean;
    noteId?: string;
    taskId?: string;
  } = {}
) {
  const { noteExists = true, taskExists = false, noteId = NOTE_ID, taskId = TASK_ID } = overrides;

  const createWindowFn = jest.fn();

  const noteRepo = {
    getNote: jest.fn().mockImplementation((id: string) => {
      if (noteExists && id === noteId) return Promise.resolve(makeNote(id));
      if (taskExists && id === taskId) return Promise.resolve(makeNote(id)); // tasks also appear as notes in noteRepo
      return Promise.resolve(null);
    }),
  };

  const taskRepo = {
    getTask: jest.fn().mockImplementation((id: string) => {
      if (taskExists && id === taskId) return Promise.resolve(makeTask(id));
      if (taskExists && id === noteId) return Promise.resolve(makeTask(id)); // if noteId is actually a task
      return Promise.resolve(null);
    }),
  };

  const folderRepo = {
    getFolder: jest.fn().mockResolvedValue(null),
  };

  const database = {
    getNote: jest.fn().mockImplementation((id: string) => {
      if (noteExists && id === noteId) return Promise.resolve(makeNote(id));
      if (taskExists && id === taskId) return Promise.resolve(makeNote(id));
      return Promise.resolve(null);
    }),
    getFolder: jest.fn().mockResolvedValue(null),
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getFolderRepository: jest.fn().mockReturnValue(folderRepo),
  };

  const crdtManager = {
    loadNote: jest.fn(),
    getDocument: jest.fn(),
    unloadNote: jest.fn(),
    getVectorClock: jest.fn().mockReturnValue(undefined),
  };

  const eventBus = { emit: jest.fn(), on: jest.fn() };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
    createWindowFn,
    openedEventDebouncer: { shouldEmit: jest.fn().mockReturnValue(true), clear: jest.fn() },
    eventBus,
  } as unknown as HandlerContext;

  return { ctx, createWindowFn, taskRepo, noteRepo, crdtManager, eventBus };
}

describe('POST /cli/open — type checking', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`open-endpoint-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns 422 when noteOnly:true and ID resolves to a task', async () => {
    // The noteId given is actually a task
    const { ctx } = buildMockContext({ noteExists: false, taskExists: true, taskId: NOTE_ID });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/open',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ noteId: NOTE_ID, noteOnly: true }),
    });

    expect(res.statusCode).toBe(422);
    const body = JSON.parse(res.body) as { error: string };
    expect(body.error).toContain('task');
    expect(body.error).toContain('notecove task open');
  });

  it('succeeds when noteOnly:true and ID is a real note', async () => {
    const { ctx, createWindowFn } = buildMockContext({ noteExists: true, taskExists: false });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/open',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ noteId: NOTE_ID, noteOnly: true }),
    });

    expect(res.statusCode).toBe(200);
    expect(createWindowFn).toHaveBeenCalledWith(expect.objectContaining({ noteId: NOTE_ID }));
  });

  it('calls createWindowFn with taskId when noteId resolves to a task (no noteOnly)', async () => {
    // The noteId given is actually a task — smart routing should use taskId
    const { ctx, createWindowFn } = buildMockContext({
      noteExists: false,
      taskExists: true,
      taskId: NOTE_ID, // same id — the id IS a task
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/open',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ noteId: NOTE_ID }),
    });

    expect(res.statusCode).toBe(200);
    expect(createWindowFn).toHaveBeenCalledWith(expect.objectContaining({ taskId: NOTE_ID }));
    // Should NOT be called with noteId
    expect(createWindowFn).not.toHaveBeenCalledWith(expect.objectContaining({ noteId: NOTE_ID }));
  });

  it('calls createWindowFn with taskId when taskId body field is used', async () => {
    const { ctx, createWindowFn } = buildMockContext({
      noteExists: false,
      taskExists: true,
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/open',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ taskId: TASK_ID }),
    });

    expect(res.statusCode).toBe(200);
    expect(createWindowFn).toHaveBeenCalledWith(expect.objectContaining({ taskId: TASK_ID }));
  });

  it('calls createWindowFn with minimal:true when taskId body field is used', async () => {
    const { ctx, createWindowFn } = buildMockContext({
      noteExists: false,
      taskExists: true,
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/open',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ taskId: TASK_ID }),
    });

    expect(res.statusCode).toBe(200);
    expect(createWindowFn).toHaveBeenCalledWith(expect.objectContaining({ minimal: true }));
  });

  it('calls createWindowFn with minimal:true when noteId smart-routes to a task', async () => {
    const { ctx, createWindowFn } = buildMockContext({
      noteExists: false,
      taskExists: true,
      taskId: NOTE_ID,
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/open',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ noteId: NOTE_ID }),
    });

    expect(res.statusCode).toBe(200);
    expect(createWindowFn).toHaveBeenCalledWith(expect.objectContaining({ minimal: true }));
  });

  it('returns 404 when taskId not found', async () => {
    const { ctx } = buildMockContext({ noteExists: false, taskExists: false });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/open',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ taskId: TASK_ID }),
    });

    expect(res.statusCode).toBe(404);
  });
});

describe('POST /cli/open — vectorClock on opened events', () => {
  let server: FastifyInstance;
  const mockVectorClock = { 'instance-1': { sequence: 5, offset: 100, file: 'log-0' } };

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`open-endpoint-vc-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  function findEmittedEvent(eventBus: { emit: jest.Mock }, type: string) {
    const call = eventBus.emit.mock.calls.find((c) => (c[0] as { type: string }).type === type);
    return call?.[0] as { payload: Record<string, unknown> } | undefined;
  }

  it('includes vectorClock on task.opened when taskId is given explicitly', async () => {
    const { ctx, crdtManager, eventBus } = buildMockContext({
      noteExists: false,
      taskExists: true,
    });
    crdtManager.getVectorClock.mockReturnValue(mockVectorClock);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/open',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ taskId: TASK_ID }),
    });

    expect(res.statusCode).toBe(200);
    expect(crdtManager.getVectorClock).toHaveBeenCalledWith(TASK_ID);
    expect(findEmittedEvent(eventBus, 'task.opened')?.payload).toMatchObject({
      vectorClock: mockVectorClock,
    });
  });

  it('includes vectorClock on task.opened when noteId smart-routes to a task', async () => {
    const { ctx, crdtManager, eventBus } = buildMockContext({
      noteExists: false,
      taskExists: true,
      taskId: NOTE_ID,
    });
    crdtManager.getVectorClock.mockReturnValue(mockVectorClock);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/open',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ noteId: NOTE_ID }),
    });

    expect(res.statusCode).toBe(200);
    expect(crdtManager.getVectorClock).toHaveBeenCalledWith(NOTE_ID);
    expect(findEmittedEvent(eventBus, 'task.opened')?.payload).toMatchObject({
      vectorClock: mockVectorClock,
    });
  });

  it('includes vectorClock on note.opened', async () => {
    const { ctx, crdtManager, eventBus } = buildMockContext({
      noteExists: true,
      taskExists: false,
    });
    crdtManager.getVectorClock.mockReturnValue(mockVectorClock);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/open',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ noteId: NOTE_ID }),
    });

    expect(res.statusCode).toBe(200);
    expect(crdtManager.getVectorClock).toHaveBeenCalledWith(NOTE_ID);
    expect(findEmittedEvent(eventBus, 'note.opened')?.payload).toMatchObject({
      vectorClock: mockVectorClock,
    });
  });

  it('omits vectorClock when the doc is not loaded (getVectorClock returns undefined)', async () => {
    const { ctx, crdtManager, eventBus } = buildMockContext({
      noteExists: true,
      taskExists: false,
    });
    crdtManager.getVectorClock.mockReturnValue(undefined);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/open',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ noteId: NOTE_ID }),
    });

    expect(res.statusCode).toBe(200);
    expect(findEmittedEvent(eventBus, 'note.opened')?.payload['vectorClock']).toBeUndefined();
  });
});
