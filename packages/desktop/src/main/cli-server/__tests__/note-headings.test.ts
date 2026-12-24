/**
 * @jest-environment node
 *
 * Tests for GET /cli/notes/:noteId/headings endpoint.
 *
 * This endpoint returns the heading list stored in the database for a note.
 * Headings are populated when the editor opens a note (headingIdPlugin assigns
 * random IDs to headings and writes them to headings_json in the DB).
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
import type { HeadingInfo } from '@notecove/shared';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'note-headings-test-abc123';

function buildMockContext(headings: HeadingInfo[], noteExists = true) {
  const noteRepo = {
    getNote: jest.fn().mockResolvedValue(
      noteExists
        ? {
            id: NOTE_ID,
            title: 'Test Note',
            sdId: 'sd-1',
            folderId: 'folder-1',
            created: 1000,
            modified: 1000,
            deleted: false,
            pinned: false,
            contentPreview: '',
            contentText: '',
          }
        : null
    ),
    getHeadingsForNote: jest.fn().mockResolvedValue(headings),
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

describe('GET /cli/notes/:noteId/headings', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-headings-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns headings for a note with populated headings', async () => {
    const headings: HeadingInfo[] = [
      { id: 'h_abc12345', text: 'Introduction', level: 1 },
      { id: 'h_def67890', text: 'Section One', level: 2 },
      { id: 'h_ghi11111', text: 'Subsection', level: 3 },
    ];
    const { ctx } = buildMockContext(headings);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/headings`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { headings: HeadingInfo[] };
    expect(body.headings).toEqual(headings);
  });

  it('returns empty array for a note with no headings', async () => {
    const { ctx } = buildMockContext([]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/headings`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { headings: HeadingInfo[] };
    expect(body.headings).toEqual([]);
  });

  it('returns 404 when the note does not exist', async () => {
    const { ctx } = buildMockContext([], false);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/nonexistent-note-id/headings`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(404);
  });

  it('returns 401 without auth token', async () => {
    const { ctx } = buildMockContext([]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/headings`,
    });

    expect(res.statusCode).toBe(401);
  });

  it('each heading has id, text, and level fields', async () => {
    const headings: HeadingInfo[] = [{ id: 'h_abc12345', text: 'My Heading', level: 2 }];
    const { ctx } = buildMockContext(headings);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/headings`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { headings: HeadingInfo[] };
    const heading = body.headings[0]!;
    expect(heading).toHaveProperty('id');
    expect(heading).toHaveProperty('text');
    expect(heading).toHaveProperty('level');
    expect(heading.id).toMatch(/^h_[A-Za-z0-9_-]{8}$/);
  });
});
