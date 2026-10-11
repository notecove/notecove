/**
 * @jest-environment node
 *
 * Tests for PATCH /cli/notes/:noteId cross-SD folder move.
 *
 * A cross-SD move replaces note X with a new note Y. The CLI path must broadcast
 * note:migrated (before note:deleted) so renderer tabs showing X can follow to Y.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

// The migration itself and wikilink rewriting have their own tests
jest.mock('../../services/crdt-migration-service', () => ({
  CrdtMigrationService: jest.fn().mockImplementation(() => ({
    migrate: jest.fn().mockResolvedValue(undefined),
  })),
}));
jest.mock('../../utils/note-move-helpers.js', () => ({
  rewriteWikilinksForMove: jest.fn().mockResolvedValue(undefined),
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'note-x-001';
const NEW_NOTE_ID = 'note-y-002';
const SOURCE_SD_ID = 'sd-source';
const TARGET_SD_ID = 'sd-target';
const TARGET_FOLDER_ID = 'folder-target-001';

function buildMockContext() {
  const note = {
    id: NOTE_ID,
    title: 'My Note',
    sdId: SOURCE_SD_ID,
    folderId: 'folder-source-001',
    deleted: false,
    pinned: false,
    contentPreview: '',
    contentText: '',
    created: 1,
    modified: 1,
  };

  const noteRepo = {
    getNote: jest.fn().mockResolvedValue(note),
    moveNoteToFolderCrossSD: jest.fn().mockResolvedValue({ ...note, id: NEW_NOTE_ID }),
  };

  const database = {
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getTaskRepository: jest.fn().mockReturnValue({ getTask: jest.fn().mockResolvedValue(null) }),
    getFolder: jest
      .fn()
      .mockImplementation(async (id: string) =>
        id === TARGET_FOLDER_ID ? { id, sdId: TARGET_SD_ID, deleted: false } : null
      ),
    getStorageDir: jest.fn().mockResolvedValue({ id: 'sd', path: '/tmp/sd' }),
    upsertNote: jest.fn().mockResolvedValue(undefined),
  };

  const broadcastToAll = jest.fn();
  const ctx = {
    database,
    crdtManager: {},
    broadcastToAll,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'test-profile',
  } as unknown as HandlerContext;

  return { ctx, broadcastToAll };
}

describe('PATCH /cli/notes/:noteId cross-SD move', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-move-migrated-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('broadcasts note:migrated (old -> new id) before note:deleted', async () => {
    const { ctx, broadcastToAll } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ folderId: TARGET_FOLDER_ID }),
    });

    expect(res.statusCode).toBe(200);

    const calls = broadcastToAll.mock.calls as [string, unknown][];
    const channels = calls.map((c) => c[0]);
    const migrated = calls.find((c) => c[0] === 'note:migrated');
    expect(migrated).toBeDefined();
    expect(migrated![1]).toEqual({
      oldNoteId: NOTE_ID,
      newNoteId: expect.any(String),
      sdId: TARGET_SD_ID,
      folderId: TARGET_FOLDER_ID,
    });
    expect(channels.indexOf('note:migrated')).toBeLessThan(channels.indexOf('note:deleted'));
  });
});
