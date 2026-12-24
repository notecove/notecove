/**
 * @jest-environment node
 *
 * Tests for CLI tools endpoints (POST /cli/tools/reindex-indexes).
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
import { syncNoteIndexes } from '../../sync-note-indexes.js';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

function buildMockContext(notes: { id: string; content_text: string }[]) {
  const adapter = {
    all: jest.fn().mockResolvedValue(notes),
    exec: jest.fn().mockResolvedValue(undefined),
    get: jest.fn().mockResolvedValue(undefined),
  };

  const database = {
    getAdapter: jest.fn().mockReturnValue(adapter),
    getTaskRepository: jest.fn().mockReturnValue({ getTask: jest.fn().mockResolvedValue(null) }),
    getProjectRepository: jest.fn().mockReturnValue({
      getStates: jest.fn().mockResolvedValue([]),
      getTypes: jest.fn().mockResolvedValue([]),
      getTaskIdsForProject: jest.fn().mockResolvedValue([]),
      getActiveTaskIdsForProject: jest.fn().mockResolvedValue([]),
    }),
  };

  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue(null),
    getDocument: jest.fn().mockReturnValue(undefined),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, adapter };
}

describe('POST /cli/tools/reindex-indexes', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`tools-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
    (syncNoteIndexes as jest.Mock).mockClear();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('calls syncNoteIndexes for each non-deleted note with content', async () => {
    const notes = [
      { id: 'note-1', content_text: 'Content with #work' },
      { id: 'note-2', content_text: 'Content with #project and #urgent' },
    ];
    const { ctx } = buildMockContext(notes);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/tools/reindex-indexes',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(syncNoteIndexes).toHaveBeenCalledTimes(2);
    expect(syncNoteIndexes).toHaveBeenCalledWith(expect.anything(), 'note-1', 'Content with #work');
    expect(syncNoteIndexes).toHaveBeenCalledWith(
      expect.anything(),
      'note-2',
      'Content with #project and #urgent'
    );
  });

  it('returns count of reindexed notes', async () => {
    const notes = [
      { id: 'note-1', content_text: 'Content A' },
      { id: 'note-2', content_text: 'Content B' },
      { id: 'note-3', content_text: 'Content C' },
    ];
    const { ctx } = buildMockContext(notes);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/tools/reindex-indexes',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { success: boolean; count: number };
    expect(body.success).toBe(true);
    expect(body.count).toBe(3);
  });

  it('continues reindexing when one note fails', async () => {
    const notes = [
      { id: 'note-1', content_text: 'Content A' },
      { id: 'note-2', content_text: 'Content B' },
    ];
    const { ctx } = buildMockContext(notes);
    (syncNoteIndexes as jest.Mock)
      .mockRejectedValueOnce(new Error('db failure'))
      .mockResolvedValueOnce(undefined);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/tools/reindex-indexes',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(syncNoteIndexes).toHaveBeenCalledTimes(2);
  });
});
