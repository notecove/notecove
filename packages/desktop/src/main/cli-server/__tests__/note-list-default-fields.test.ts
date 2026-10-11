/**
 * @jest-environment node
 *
 * Tests for GET /cli/notes default response shape (Issue #6 / #7).
 *
 * By default, list items must never include the raw `headingsJson` cache
 * field (doubly-JSON-encoded; use GET /cli/notes/:noteId/headings instead),
 * and must not leak real `contentText` (list queries are preview-only;
 * use GET /cli/notes/:noteId to load full content).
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
    // Simulates the current leaky behavior of getActiveNotes/getRecentNotes/getColdNotes,
    // which the CLI-server layer must not pass through by default.
    contentText: 'This is the real, full note content that should not leak into list output',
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

describe('GET /cli/notes — default field selection', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-list-default-fields-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('never includes the raw headingsJson cache field', async () => {
    setCLIServerContext(buildContext([makeNote('n1')]));

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes?limit=100',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { notes: Record<string, unknown>[] };
    expect(body.notes).toHaveLength(1);
    expect(body.notes[0]).not.toHaveProperty('headingsJson');
  });

  it('omits or empties contentText by default', async () => {
    setCLIServerContext(buildContext([makeNote('n1')]));

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes?limit=100',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { notes: Record<string, unknown>[] };
    expect(body.notes).toHaveLength(1);
    expect(body.notes[0]!['contentText'] ?? '').toBe('');
  });
});
