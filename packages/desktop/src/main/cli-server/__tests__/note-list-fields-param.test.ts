/**
 * @jest-environment node
 *
 * Tests for the `fields` query-param opt-in on GET /cli/notes.
 *
 * By default, list responses omit contentText and headingsJson (see
 * note-list-default-fields.test.ts). `?fields=contentText` opts back into
 * real contentText. An unknown field name (including `headingsJson`, which
 * is never selectable) returns 400 with a helpful error.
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
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const SD_ID = 'sd-1';

function makeNote(id: string) {
  return {
    id,
    title: `Note ${id}`,
    sdId: SD_ID,
    folderId: 'folder-1',
    created: 1000,
    modified: 2000,
    deleted: false,
    pinned: false,
    contentPreview: 'preview',
    contentText: 'Real content text',
    headingsJson: JSON.stringify([{ id: 'h_abc12345', text: 'Introduction', level: 1 }]),
  };
}

function buildContext(notes: ReturnType<typeof makeNote>[]) {
  const noteRepo = {
    getActiveNotes: jest.fn().mockResolvedValue(notes),
    getNotesByFolder: jest.fn().mockResolvedValue(notes),
  };

  const database = {
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getAllStorageDirs: jest.fn().mockResolvedValue([{ id: SD_ID }]),
  };

  return {
    database,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;
}

describe('GET /cli/notes — fields param', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-list-fields-param-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns real contentText when fields=contentText is requested', async () => {
    setCLIServerContext(buildContext([makeNote('n1')]));

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes?fields=contentText&limit=100',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { notes: Record<string, unknown>[] };
    expect(body.notes).toHaveLength(1);
    expect(body.notes[0]!['contentText']).toBe('Real content text');
  });

  it('rejects an unknown field name with a 400 and a helpful error', async () => {
    setCLIServerContext(buildContext([makeNote('n1')]));

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes?fields=bogusField&limit=100',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as { error: string };
    expect(body.error).toMatch(/bogusField/);
  });

  it('rejects headingsJson as a requested field', async () => {
    setCLIServerContext(buildContext([makeNote('n1')]));

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes?fields=headingsJson&limit=100',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as { error: string };
    expect(body.error).toMatch(/headingsJson/);
  });
});
