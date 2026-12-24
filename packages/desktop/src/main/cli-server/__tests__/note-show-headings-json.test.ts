/**
 * @jest-environment node
 *
 * Tests for GET /cli/notes/:noteId response shape.
 *
 * The handler builds its response via `{ ...note, content, ... }`, spreading
 * the full NoteCache row (including the internal, doubly-JSON-encoded
 * `headingsJson` cache field) directly into the public JSON response. Callers
 * who want headings should use GET /cli/notes/:noteId/headings, which already
 * returns a clean, parsed HeadingInfo[]. `headingsJson` must not leak here.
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
const NOTE_ID = 'note-show-test-abc123';

function buildMockContext() {
  const note = {
    id: NOTE_ID,
    title: 'Test Note',
    sdId: 'sd-1',
    folderId: 'folder-1',
    created: 1000,
    modified: 1000,
    deleted: false,
    pinned: false,
    contentPreview: 'Some preview text',
    contentText: 'Some real content text',
    headingsJson: JSON.stringify([{ id: 'h_abc12345', text: 'Introduction', level: 1 }]),
  };

  const noteRepo = {
    getNote: jest.fn().mockResolvedValue(note),
    getHeadingsForNote: jest.fn().mockResolvedValue([]),
  };

  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(null),
  };

  const database = {
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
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

  return { ctx, noteRepo };
}

describe('GET /cli/notes/:noteId response shape', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-show-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('does not include the raw headingsJson cache field', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body).not.toHaveProperty('headingsJson');
  });

  it('still includes real contentText', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body['contentText']).toBe('Some real content text');
  });
});
