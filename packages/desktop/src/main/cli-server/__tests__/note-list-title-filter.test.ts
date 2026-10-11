/**
 * @jest-environment node
 *
 * Tests for the `title` query-param filter on GET /cli/notes.
 *
 * The server fetches all active notes and applies a case-insensitive substring
 * match when `title` is provided, before pagination. Without a `title` param
 * the endpoint returns all notes (subject to `limit`).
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

function makeNote(id: string, title: string) {
  return {
    id,
    title,
    sdId: SD_ID,
    folderId: 'folder-1',
    created: 1000,
    modified: 2000,
    deleted: false,
    pinned: false,
    contentPreview: '',
    contentText: '',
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

describe('GET /cli/notes — title filter', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-title-filter-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns all notes when no title param is given', async () => {
    const notes = [
      makeNote('n1', 'Meeting notes'),
      makeNote('n2', 'Dr. Honig'),
      makeNote('n3', 'Grocery list'),
    ];
    setCLIServerContext(buildContext(notes));

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes?limit=100',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.notes).toHaveLength(3);
  });

  it('filters by exact title (case-insensitive)', async () => {
    const notes = [
      makeNote('n1', 'Meeting notes'),
      makeNote('n2', 'Dr. Honig'),
      makeNote('n3', 'Grocery list'),
    ];
    setCLIServerContext(buildContext(notes));

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes?title=Dr.%20Honig&limit=100',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.notes).toHaveLength(1);
    expect(body.notes[0].id).toBe('n2');
  });

  it('filters are case-insensitive', async () => {
    const notes = [
      makeNote('n1', 'Meeting notes'),
      makeNote('n2', 'Dr. Honig'),
      makeNote('n3', 'Grocery list'),
    ];
    setCLIServerContext(buildContext(notes));

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes?title=dr.%20honig&limit=100',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.notes).toHaveLength(1);
    expect(body.notes[0].id).toBe('n2');
  });

  it('returns empty array when no title matches', async () => {
    const notes = [makeNote('n1', 'Meeting notes'), makeNote('n2', 'Dr. Honig')];
    setCLIServerContext(buildContext(notes));

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes?title=nonexistent&limit=100',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.notes).toHaveLength(0);
  });

  it('matches notes whose title contains the search substring', async () => {
    const notes = [
      makeNote('n1', 'Meeting notes'),
      makeNote('n2', 'Pre-meeting prep'),
      makeNote('n3', 'Grocery list'),
    ];
    setCLIServerContext(buildContext(notes));

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes?title=meeting&limit=100',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.notes).toHaveLength(2);
    expect(body.notes.map((n: { id: string }) => n.id).sort()).toEqual(['n1', 'n2']);
  });

  it('notes beyond the default limit=50 are found when title filter is used', async () => {
    // Simulate 60 notes; the target is the 60th one
    const manyNotes = Array.from({ length: 59 }, (_, i) =>
      makeNote(`n${i}`, `Unrelated note ${i}`)
    );
    manyNotes.push(makeNote('n59', 'The Hidden Note'));
    setCLIServerContext(buildContext(manyNotes));

    // Without title — default limit=50 means note n59 is not returned
    const resWithout = await server.inject({
      method: 'GET',
      url: '/cli/notes',
      headers: { authorization: AUTH_HEADER },
    });
    const bodyWithout = JSON.parse(resWithout.body);
    expect(bodyWithout.notes.map((n: { id: string }) => n.id)).not.toContain('n59');

    // With title filter + high limit — should find it
    const resWith = await server.inject({
      method: 'GET',
      url: '/cli/notes?title=Hidden&limit=10000',
      headers: { authorization: AUTH_HEADER },
    });
    expect(resWith.statusCode).toBe(200);
    const bodyWith = JSON.parse(resWith.body);
    expect(bodyWith.notes).toHaveLength(1);
    expect(bodyWith.notes[0].id).toBe('n59');
  });
});
