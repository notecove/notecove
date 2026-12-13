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
import type { TaskCache } from '../../database/task-repository';
import type { FilterConfig, SortConfig, SmartFolder } from '@notecove/shared';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

function makeTask(overrides: Partial<TaskCache> = {}): TaskCache {
  return {
    id: 'task-1',
    title: 'Do the thing',
    sdId: 'sd-1',
    folderId: null,
    created: 1000,
    modified: 2000,
    deleted: false,
    pinned: false,
    contentPreview: 'preview text',
    listPosition: null,
    folderListPosition: null,
    position: null,
    assigneeId: null,
    projectId: 'proj-1',
    stateId: 'state-1',
    stateName: 'Doing',
    stateColor: '#3B82F6',
    isTerminal: false,
    typeNames: [],
    typeId: null,
    typeIds: [],
    priority: 3,
    parentTaskId: null,
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    discoveredFromCount: 0,
    projectSlugPrefix: 'PROJ',
    commentCount: 0,
    slug: { full: 'PROJ-abc:def', short: 'PROJ-abc', uniquePrefix: 'abc', rest: 'def' },
    ...overrides,
  };
}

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
    taskById?: TaskCache | null;
  } = {}
) {
  const {
    allSmartFolders = [],
    smartFolderById = null,
    createdFolder = makeSmartFolder(),
    queryResults = [],
    taskById = null,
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

  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(taskById),
  };

  const database = {
    getAllStorageDirs: jest.fn().mockResolvedValue([{ id: 'sd-1', name: 'My SD' }]),
    getSmartFolderRepository: jest.fn().mockReturnValue(sfRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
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

    it('creates a smart folder when only a partial filter is provided (e.g. --tags only)', async () => {
      const created = makeSmartFolder({ id: 'sf-new', name: 'My Folder' });
      const { ctx, mockSfDoc } = buildMockContext({ createdFolder: created });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/smart-folders',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          sdId: 'sd-1',
          name: 'My Folder',
          filter: { tagFilter: { includeTagIds: ['tag-1'], excludeTagIds: null } },
        }),
      });

      expect(res.statusCode).toBe(201);
      const passedFilter = (mockSfDoc.createFolder.mock.calls[0]?.[0] as { filter: FilterConfig })
        .filter;
      expect(passedFilter.version).toBe(1);
      expect(passedFilter.tagFilter).toMatchObject({
        includeTagIds: ['tag-1'],
        excludeTagIds: null,
      });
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

    it('updates a smart folder when only a partial filter is provided (e.g. --tags only), merging with the existing filter', async () => {
      const existingFilter = makeFilter();
      existingFilter.textSearch = 'preserve me';
      const sf = makeCache({ id: 'sf-1', filterJson: JSON.stringify(existingFilter) });
      const { ctx, mockSfDoc } = buildMockContext({ smartFolderById: sf });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/smart-folders/sf-1',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          filter: { tagFilter: { includeTagIds: ['tag-1'], excludeTagIds: null } },
        }),
      });

      expect(res.statusCode).toBe(200);
      const passedFilter = (mockSfDoc.updateFolder.mock.calls[0]?.[1] as { filter: FilterConfig })
        .filter;
      expect(passedFilter.version).toBe(1);
      expect(passedFilter.tagFilter).toMatchObject({
        includeTagIds: ['tag-1'],
        excludeTagIds: null,
      });
      expect(passedFilter.textSearch).toBe('preserve me');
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
    it('returns query results for a smart folder, projected to a clean camelCase shape', async () => {
      const sf = makeCache({ id: 'sf-1' });
      const rawRow = {
        id: 'note-1',
        item_type: 'note',
        title: 'Hello',
        content_preview: 'Hello world...',
        folder_id: 'folder-1',
        modified: 12345,
        sd_id: 'sd-1',
        // Raw SQL rows carry snake_case plumbing columns that must never leak
        // into the response (ADR rule 2).
        content_md: 'Hello world, this is the full body',
        search_rank: 0.5,
      };
      const { ctx } = buildMockContext({ smartFolderById: sf, queryResults: [rawRow] });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/smart-folders/sf-1/query',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { results: Record<string, unknown>[] };
      expect(body.results).toEqual([
        {
          id: 'note-1',
          type: 'note',
          title: 'Hello',
          snippet: 'Hello world...',
          folderId: 'folder-1',
          modified: 12345,
          sdId: 'sd-1',
        },
      ]);
      expect(body.results[0]).not.toHaveProperty('content_md');
      expect(body.results[0]).not.toHaveProperty('search_rank');
    });

    it('refetches task rows and returns them in the full TaskSummary shape via formatTaskForCLI', async () => {
      const sf = makeCache({ id: 'sf-1' });
      const rawRow = { id: 'task-1', item_type: 'task', project_id: 'proj-1' };
      const task = makeTask({ id: 'task-1', title: 'Refetched task' });
      const { ctx } = buildMockContext({
        smartFolderById: sf,
        queryResults: [rawRow],
        taskById: task,
      });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/smart-folders/sf-1/query',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { results: Record<string, unknown>[] };
      expect(body.results).toHaveLength(1);
      expect(body.results[0]).toMatchObject({
        id: 'task-1',
        type: 'task',
        title: 'Refetched task',
        stateId: 'state-1',
      });
    });

    it('omits a task row whose task was deleted between query and refetch', async () => {
      const sf = makeCache({ id: 'sf-1' });
      const rawRow = { id: 'task-missing', item_type: 'task', project_id: 'proj-1' };
      const { ctx } = buildMockContext({
        smartFolderById: sf,
        queryResults: [rawRow],
        taskById: null,
      });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: '/cli/smart-folders/sf-1/query',
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { results: unknown[] };
      expect(body.results).toHaveLength(0);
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
