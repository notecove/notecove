/**
 * @jest-environment node
 *
 * Tests for SD inference in POST /cli/notes.
 *
 * The server should NOT blindly use the "active SD". Instead:
 * 1. If folderId is provided, look up the folder and use its SD.
 * 2. If no folderId and the resolved scope contains exactly one authorized SD, use it.
 * 3. If no folderId and multiple authorized SDs exist, return 400 requiring an explicit --sd arg.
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

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import type { FolderCache, StorageDirCache } from '@notecove/shared';

const AUTH_HEADER = 'Bearer test-secret';

function makeStorageDir(id: string, isActive = false): StorageDirCache {
  return { id, name: `SD ${id}`, path: `/tmp/sd-${id}`, uuid: null, created: 1000, isActive };
}

function makeFolder(id: string, sdId: string): FolderCache {
  return { id, name: `Folder ${id}`, parentId: null, sdId, order: 0, deleted: false };
}

function buildMockContext(opts: {
  /** SD that the active SD is set to in the desktop app */
  activeSdId: string;
  /** All SDs in the database */
  allSds: StorageDirCache[];
  /** Folders that exist */
  folders?: FolderCache[];
}) {
  const { activeSdId, allSds, folders = [] } = opts;

  const createdNotes: {
    id: string;
    sdId: string;
    folderId: string | null;
    [key: string]: unknown;
  }[] = [];

  const noteRepo = {
    upsertNote: jest
      .fn()
      .mockImplementation(
        (note: { id: string; sdId: string; folderId: string | null; [key: string]: unknown }) => {
          // Capture the note as created so tests can inspect sdId
          const existing = createdNotes.findIndex((n) => n.id === note.id);
          if (existing >= 0) {
            createdNotes[existing] = { ...note };
          } else {
            createdNotes.push({ ...note });
          }
          return Promise.resolve();
        }
      ),
    getNote: jest.fn().mockImplementation((id: string) => {
      return Promise.resolve(createdNotes.find((n) => n.id === id) ?? null);
    }),
  };

  const mockNoteDoc = {
    initializeNote: jest.fn(),
  };

  const mockYDoc = {
    getXmlFragment: jest.fn().mockReturnValue({ length: 0 }),
    transact: jest.fn(),
  };

  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue(mockNoteDoc),
    getDocument: jest.fn().mockReturnValue(mockYDoc),
    unloadNote: jest.fn().mockResolvedValue(undefined),
    waitForPendingUpdates: jest.fn().mockResolvedValue(undefined),
  };

  const database = {
    getActiveStorageDir: jest
      .fn()
      .mockResolvedValue(allSds.find((sd) => sd.id === activeSdId) ?? null),
    getAllStorageDirs: jest.fn().mockResolvedValue(allSds),
    getStorageDir: jest
      .fn()
      .mockImplementation((id: string) =>
        Promise.resolve(allSds.find((sd) => sd.id === id) ?? null)
      ),
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getFolder: jest.fn().mockImplementation((id: string) => {
      return Promise.resolve(folders.find((f) => f.id === id) ?? null);
    }),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, noteRepo, database, createdNotes };
}

describe('POST /cli/notes — SD inference', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = `/tmp/test-note-sd-inference-${Date.now()}.sock`;
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  describe('folderId provided — use folder SD (not activeSd)', () => {
    it('uses the folder SD when folderId is provided, even if active SD differs', async () => {
      const sdA = makeStorageDir('sd-a', false); // NOT active
      const sdB = makeStorageDir('sd-b', true); // active, but wrong SD
      const folder = makeFolder('folder-1', 'sd-a');

      const { ctx, createdNotes } = buildMockContext({
        activeSdId: 'sd-b',
        allSds: [sdA, sdB],
        folders: [folder],
      });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/notes',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ folderId: 'folder-1' }),
      });

      expect(res.statusCode).toBe(200);
      // Note should be created in sd-a (folder's SD), NOT sd-b (active SD)
      expect(createdNotes[0]?.sdId).toBe('sd-a');
    });

    it('returns 404 when folderId refers to a folder that does not exist', async () => {
      const sdA = makeStorageDir('sd-a', true);

      const { ctx } = buildMockContext({
        activeSdId: 'sd-a',
        allSds: [sdA],
        folders: [], // no folders
      });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/notes',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ folderId: 'nonexistent-folder' }),
      });

      expect(res.statusCode).toBe(404);
      const body = JSON.parse(res.body) as { error: string };
      expect(body.error).toMatch(/folder/i);
    });
  });

  describe('no folderId — infer SD from scope', () => {
    it('auto-selects the single authorized SD when no folderId is given', async () => {
      const sdA = makeStorageDir('sd-a', false); // only authorized SD, but NOT active
      const sdB = makeStorageDir('sd-b', true); // active but NOT in auth scope (test-secret grants all)

      // In test mode the test-secret grants scope.storage.mode = 'all',
      // so all SDs are authorized. We only have one SD we want authorized,
      // so put only sd-a in allSds.
      const { ctx, createdNotes } = buildMockContext({
        activeSdId: 'sd-b',
        allSds: [sdA], // only sd-a is in the DB (no sd-b)
        folders: [],
      });
      // Override getActiveStorageDir to return sd-b to prove it's NOT used
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (ctx.database as unknown as { getActiveStorageDir: jest.Mock }).getActiveStorageDir = jest
        .fn()
        .mockResolvedValue(sdB);

      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/notes',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });

      expect(res.statusCode).toBe(200);
      // Should have used sd-a (the only available SD), not sd-b (the active one)
      expect(createdNotes[0]?.sdId).toBe('sd-a');
    });

    it('returns 400 when multiple SDs exist and no folderId disambiguates', async () => {
      const sdA = makeStorageDir('sd-a', false);
      const sdB = makeStorageDir('sd-b', true); // active

      const { ctx } = buildMockContext({
        activeSdId: 'sd-b',
        allSds: [sdA, sdB],
        folders: [],
      });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/notes',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });

      expect(res.statusCode).toBe(400);
      const body = JSON.parse(res.body) as { error: string };
      // Error should mention --sd or storage dir ambiguity
      expect(body.error).toMatch(/--sd|storage dir|ambiguous/i);
    });

    it('returns 500 when no SDs exist at all', async () => {
      const { ctx } = buildMockContext({
        activeSdId: 'sd-none',
        allSds: [],
        folders: [],
      });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/notes',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });

      expect(res.statusCode).toBe(500);
    });
  });
});
