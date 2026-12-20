/**
 * @jest-environment node
 *
 * Tests for the `title` field on POST /cli/notes.
 *
 * Regression coverage for https://github.com/notecove/notecove/issues/8:
 * `note create` had no way to set an explicit title (only `note edit` did),
 * forcing callers to rely on the first line of content instead.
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
import type { StorageDirCache } from '@notecove/shared';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

function makeStorageDir(id: string): StorageDirCache {
  return { id, name: `SD ${id}`, path: `/tmp/sd-${id}`, uuid: null, created: 1000, isActive: true };
}

function buildMockContext(doc: Y.Doc) {
  const createdNotes: { id: string; title: string; [key: string]: unknown }[] = [];

  const noteRepo = {
    upsertNote: jest
      .fn()
      .mockImplementation((note: { id: string; title: string; [key: string]: unknown }) => {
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

describe('POST /cli/notes — explicit title', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-create-title-${Date.now()}-${Math.random()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('sets the note title from --title when no content is given', async () => {
    const { ctx, createdNotes } = buildMockContext(new Y.Doc());
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/notes',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'My Explicit Title' }),
    });

    expect(res.statusCode).toBe(200);
    expect(createdNotes[0]?.title).toBe('My Explicit Title');
  });

  it('lets an explicit title win over the title derived from content', async () => {
    const { ctx, createdNotes } = buildMockContext(new Y.Doc());
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/notes',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'My Explicit Title',
        content: '# Derived Heading\n\nSome body text',
        contentFormat: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(200);
    expect(createdNotes[0]?.title).toBe('My Explicit Title');
  });

  it('still derives the title from content when --title is not given', async () => {
    const { ctx, createdNotes } = buildMockContext(new Y.Doc());
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/notes',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: '# Derived Heading\n\nSome body text',
        contentFormat: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(200);
    expect(createdNotes[0]?.title).toBe('Derived Heading');
  });
});
