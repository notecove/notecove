/**
 * @jest-environment node
 *
 * Tests for headings_json population on POST /cli/notes.
 *
 * Headless note creation (CLI) must populate the headings_json DB cache the
 * same way the editor path does on first content write, so GET
 * /cli/notes/:noteId/headings and in-note anchor links ([[noteId#h_...]])
 * work immediately for notes that never pass through an editor.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

// Mock SyncDirectoryStructure to avoid real filesystem operations in tests
jest.mock('@notecove/shared', () => ({
  ...jest.requireActual('@notecove/shared'),
  SyncDirectoryStructure: jest.fn().mockImplementation(() => ({
    initializeNote: jest.fn().mockResolvedValue(undefined),
    initializeTask: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

import * as Y from 'yjs';
import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import type { StorageDirCache, HeadingInfo } from '@notecove/shared';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

function makeStorageDir(id: string): StorageDirCache {
  return { id, name: `SD ${id}`, path: `/tmp/sd-${id}`, uuid: null, created: 1000, isActive: true };
}

function buildMockContext(doc: Y.Doc) {
  const createdNotes: { id: string; title: string; headingsJson?: string | null }[] = [];

  const noteRepo = {
    upsertNote: jest
      .fn()
      .mockImplementation((note: { id: string; title: string; headingsJson?: string | null }) => {
        const existing = createdNotes.findIndex((n) => n.id === note.id);
        if (existing >= 0) {
          createdNotes[existing] = { ...note };
        } else {
          createdNotes.push({ ...note });
        }
        return Promise.resolve();
      }),
    getNote: jest.fn().mockImplementation((id: string) => {
      return Promise.resolve(createdNotes.find((n) => n.id === id) ?? null);
    }),
  };

  const mockNoteDoc = {
    initializeNote: jest.fn(),
  };

  const sdA = makeStorageDir('sd-a');

  const database = {
    getAllStorageDirs: jest.fn().mockResolvedValue([sdA]),
    getStorageDir: jest.fn().mockResolvedValue(sdA),
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getFolder: jest.fn().mockResolvedValue(null),
    getProjectRepository: jest.fn().mockReturnValue({
      listProjects: jest.fn().mockResolvedValue([]),
    }),
  };

  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue(mockNoteDoc),
    getDocument: jest.fn().mockReturnValue(doc),
    unloadNote: jest.fn().mockResolvedValue(undefined),
    waitForPendingUpdates: jest.fn().mockResolvedValue(undefined),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, createdNotes };
}

describe('POST /cli/notes — headings_json population', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-create-headings-${Date.now()}-${Math.random()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('populates headings_json with a valid id for a single heading', async () => {
    const { ctx, createdNotes } = buildMockContext(new Y.Doc());
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/notes',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: '# My Heading\n\nSome body text',
        contentFormat: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(200);
    const headingsJson = createdNotes[0]?.headingsJson;
    expect(headingsJson).toBeTruthy();
    const headings = JSON.parse(headingsJson as string) as HeadingInfo[];
    expect(headings).toHaveLength(1);
    expect(headings[0]?.text).toBe('My Heading');
    expect(headings[0]?.level).toBe(1);
    expect(headings[0]?.id).toMatch(/^h_[A-Za-z0-9_-]{8}$/);
  });

  it('populates headings_json with distinct ids for multiple headings', async () => {
    const { ctx, createdNotes } = buildMockContext(new Y.Doc());
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/notes',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: '# One\n\nBody\n\n## Two\n\nMore body',
        contentFormat: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(200);
    const headings = JSON.parse(createdNotes[0]?.headingsJson as string) as HeadingInfo[];
    expect(headings).toHaveLength(2);
    expect(headings[0]?.text).toBe('One');
    expect(headings[1]?.text).toBe('Two');
    expect(new Set(headings.map((h) => h.id)).size).toBe(2);
  });

  it('leaves headings_json null when content has no headings', async () => {
    const { ctx, createdNotes } = buildMockContext(new Y.Doc());
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/notes',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: 'Just a plain paragraph, no headings here.',
        contentFormat: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(200);
    expect(createdNotes[0]?.headingsJson ?? null).toBeNull();
  });

  it('leaves headings_json null when no content is given at all', async () => {
    const { ctx, createdNotes } = buildMockContext(new Y.Doc());
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/notes',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'No content note' }),
    });

    expect(res.statusCode).toBe(200);
    expect(createdNotes[0]?.headingsJson ?? null).toBeNull();
  });
});
