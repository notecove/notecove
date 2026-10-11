/**
 * @jest-environment node
 *
 * Tests for smart folder CLI endpoints:
 *   GET    /cli/smart-folders           — list all smart folders (optionally filtered by ?sdId=)
 *   GET    /cli/smart-folders/:id       — get single smart folder
 *   POST   /cli/smart-folders           — create smart folder
 *   PATCH  /cli/smart-folders/:id       — update smart folder
 *   DELETE /cli/smart-folders/:id       — delete smart folder
 *   GET    /cli/smart-folders/:id/query — run smart folder query
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import type { SmartFolderCache } from '../../database/smart-folder-repository';
import type { FilterConfig, SortConfig, SmartFolder } from '@notecove/shared';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

function makeFilter(): FilterConfig {
  return {
    version: 1,
    itemTypes: ['note', 'task'],
    folderIds: null,
    includeSubfolders: true,
    tagFilter: null,
    textSearch: null,
    createdAfter: null,
    createdBefore: null,
    modifiedAfter: null,
    modifiedBefore: null,
    combineMode: 'and',
  };
}

function makeSort(): SortConfig {
  return { field: 'modified', direction: 'desc' };
}

function makeCache(overrides: Partial<SmartFolderCache> = {}): SmartFolderCache {
  return {
    id: 'sf-1',
    sdId: 'sd-1',
    name: 'Test Folder',
    icon: 'star',
    filterJson: JSON.stringify(makeFilter()),
    sortJson: JSON.stringify(makeSort()),
    created: 1000,
    modified: 2000,
    deleted: false,
    order: 0,
    ...overrides,
  };
}

function makeSmartFolder(overrides: Partial<SmartFolder> = {}): SmartFolder {
  return {
    id: 'sf-1',
    name: 'Test Folder',
    icon: 'star',
    filter: makeFilter(),
    sort: makeSort(),
    sdId: 'sd-1',
    created: 1000,
    modified: 2000,
    deleted: false,
    order: 0,
    ...overrides,
  };
}

function buildMockContext(
  opts: {
    allSmartFolders?: SmartFolderCache[];
    smartFolderById?: SmartFolderCache | null;
    createdFolder?: SmartFolder;
    queryResults?: Record<string, unknown>[];
  } = {}
) {
  const {
    allSmartFolders = [],
    smartFolderById = null,
    createdFolder = makeSmartFolder(),
    queryResults = [],
  } = opts;

  const mockSfDoc = {
    createFolder: jest.fn().mockReturnValue(createdFolder),
    updateFolder: jest.fn(),
    deleteFolder: jest.fn(),
    getAllFolders: jest.fn().mockReturnValue([]),
  };

  const sfRepo = {
    getSmartFolder: jest.fn().mockResolvedValue(smartFolderById),
    getSmartFoldersBySd: jest
      .fn()
      .mockImplementation(async (sdId: string) => allSmartFolders.filter((sf) => sf.sdId === sdId)),
    getAllSmartFolders: jest.fn().mockResolvedValue(allSmartFolders),
    deleteAllItemPositions: jest.fn().mockResolvedValue(undefined),
    executeQuery: jest.fn().mockResolvedValue(queryResults),
  };

  const database = {
    getAllStorageDirs: jest.fn().mockResolvedValue([{ id: 'sd-1', name: 'My SD' }]),
    getSmartFolderRepository: jest.fn().mockReturnValue(sfRepo),
    getTag: jest.fn().mockResolvedValue(null),
  };

  const crdtManager = {
    loadSmartFolderDoc: jest.fn().mockResolvedValue(mockSfDoc),
    syncSmartFoldersToCache: jest.fn().mockResolvedValue(undefined),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    eventBus: { emit: jest.fn() },
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, sfRepo, mockSfDoc };
}

describe('Smart folder CLI endpoints', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`sf-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  // ---------------------------------------------------------------------------
  // GET /cli/smart-folders
  // ---------------------------------------------------------------------------
  describe('GET /cli/smart-folders', () => {
    it('returns all smart folders across SDs', async () => {
      const sf1 = makeCache({ id: 'sf-1', sdId: 'sd-1', name: 'Alpha' });
      const sf2 = makeCache({ id: 'sf-2', sdId: 'sd-2', name: 'Beta' });
      const { ctx } = buildMockContext({ allSmartFolders: [sf1, sf2] });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/smart-folders',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { smartFolders: SmartFolderCache[] };
      expect(body.smartFolders).toHaveLength(2);
    });

    it('filters by sdId when ?sdId= query param provided', async () => {
      const sf1 = makeCache({ id: 'sf-1', sdId: 'sd-1', name: 'Alpha' });
      const sf2 = makeCache({ id: 'sf-2', sdId: 'sd-2', name: 'Beta' });
      const { ctx } = buildMockContext({ allSmartFolders: [sf1, sf2] });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/smart-folders?sdId=sd-1',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { smartFolders: SmartFolderCache[] };
      expect(body.smartFolders).toHaveLength(1);
      expect(body.smartFolders[0]!.id).toBe('sf-1');
    });

    it('returns 401 without auth', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/smart-folders',
      });

      expect(res.statusCode).toBe(401);
    });
  });

  // ---------------------------------------------------------------------------
  // GET /cli/smart-folders/:id
  // ---------------------------------------------------------------------------
  describe('GET /cli/smart-folders/:id', () => {
    it('returns the smart folder when found', async () => {
      const sf = makeCache({ id: 'sf-42' });
      const { ctx } = buildMockContext({ smartFolderById: sf });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/smart-folders/sf-42',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { smartFolder: SmartFolderCache };
      expect(body.smartFolder.id).toBe('sf-42');
    });

    it('returns 404 when smart folder not found', async () => {
      const { ctx } = buildMockContext({ smartFolderById: null });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/smart-folders/sf-missing',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns 401 without auth', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/smart-folders/sf-1',
      });

      expect(res.statusCode).toBe(401);
    });
  });

  // ---------------------------------------------------------------------------
  // POST /cli/smart-folders
  // ---------------------------------------------------------------------------
  describe('POST /cli/smart-folders', () => {
    it('creates a smart folder and returns it', async () => {
      const created = makeSmartFolder({ id: 'sf-new', name: 'My Folder' });
      const { ctx } = buildMockContext({ createdFolder: created });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/smart-folders',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          sdId: 'sd-1',
          name: 'My Folder',
          icon: 'star',
          filter: makeFilter(),
          sort: makeSort(),
        }),
      });

      expect(res.statusCode).toBe(201);
      const body = JSON.parse(res.body) as { smartFolder: SmartFolder };
      expect(body.smartFolder.id).toBe('sf-new');
      expect(body.smartFolder.name).toBe('My Folder');
    });

    it('returns 400 when name is missing', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/smart-folders',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          sdId: 'sd-1',
          icon: 'star',
          filter: makeFilter(),
          sort: makeSort(),
        }),
      });

      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when sdId is missing', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/smart-folders',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Test',
          icon: 'star',
          filter: makeFilter(),
          sort: makeSort(),
        }),
      });

      expect(res.statusCode).toBe(400);
    });

    it('returns 401 without auth', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/smart-folders',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sdId: 'sd-1',
          name: 'Test',
          icon: 'star',
          filter: makeFilter(),
          sort: makeSort(),
        }),
      });

      expect(res.statusCode).toBe(401);
    });
  });

  // ---------------------------------------------------------------------------
  // PATCH /cli/smart-folders/:id
  // ---------------------------------------------------------------------------
  describe('PATCH /cli/smart-folders/:id', () => {
    it('updates a smart folder successfully', async () => {
      const sf = makeCache({ id: 'sf-1' });
      const { ctx } = buildMockContext({ smartFolderById: sf });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/smart-folders/sf-1',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Renamed Folder' }),
      });

      expect(res.statusCode).toBe(200);
    });

    it('returns 404 when smart folder not found', async () => {
      const { ctx } = buildMockContext({ smartFolderById: null });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/smart-folders/sf-missing',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'New Name' }),
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns 400 when no update fields provided', async () => {
      const sf = makeCache({ id: 'sf-1' });
      const { ctx } = buildMockContext({ smartFolderById: sf });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/smart-folders/sf-1',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });

      expect(res.statusCode).toBe(400);
    });

    it('returns 401 without auth', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/smart-folders/sf-1',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'New Name' }),
      });

      expect(res.statusCode).toBe(401);
    });
  });

  // ---------------------------------------------------------------------------
  // DELETE /cli/smart-folders/:id
  // ---------------------------------------------------------------------------
  describe('DELETE /cli/smart-folders/:id', () => {
    it('deletes a smart folder successfully', async () => {
      const sf = makeCache({ id: 'sf-1' });
      const { ctx } = buildMockContext({ smartFolderById: sf });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'DELETE',
        url: '/cli/smart-folders/sf-1',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
    });

    it('returns 404 when smart folder not found', async () => {
      const { ctx } = buildMockContext({ smartFolderById: null });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'DELETE',
        url: '/cli/smart-folders/sf-missing',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns 401 without auth', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'DELETE',
        url: '/cli/smart-folders/sf-1',
      });

      expect(res.statusCode).toBe(401);
    });
  });

  // ---------------------------------------------------------------------------
  // GET /cli/smart-folders/:id/query
  // ---------------------------------------------------------------------------
  describe('GET /cli/smart-folders/:id/query', () => {
    it('returns query results for a smart folder', async () => {
      const sf = makeCache({ id: 'sf-1' });
      const results = [{ id: 'note-1', title: 'Hello' }];
      const { ctx } = buildMockContext({ smartFolderById: sf, queryResults: results });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/smart-folders/sf-1/query',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { results: unknown[] };
      expect(body.results).toHaveLength(1);
    });

    it('returns 404 when smart folder not found', async () => {
      const { ctx } = buildMockContext({ smartFolderById: null });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/smart-folders/sf-missing/query',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(404);
    });

    it('respects ?limit= query param', async () => {
      const sf = makeCache({ id: 'sf-1' });
      const { ctx, sfRepo } = buildMockContext({ smartFolderById: sf });
      setCLIServerContext(ctx);

      await server.inject({
        method: 'GET',
        url: '/cli/smart-folders/sf-1/query?limit=5',
        headers: { authorization: AUTH_HEADER },
      });

      expect(sfRepo.executeQuery).toHaveBeenCalled();
    });

    it('returns 401 without auth', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/smart-folders/sf-1/query',
      });

      expect(res.statusCode).toBe(401);
    });
  });
});
