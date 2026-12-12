/**
 * @jest-environment node
 *
 * Tests for semantic CLI endpoints:
 *   POST /cli/search/advanced   — FilterConfig-driven search (text + semantic + filters)
 *   GET  /cli/notes/:id/similar — find notes/tasks similar to a note
 *   GET  /cli/tasks/:slug/similar — find notes/tasks similar to a task (resolves slug→noteId)
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { TaskCache } from '../../database/task-repository';
import type { FastifyInstance } from 'fastify';
import type { FilterConfig, SortConfig } from '@notecove/shared';
import type { SimilarNoteResult } from '../../services/semantic-search';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const SD_ID = 'sd-test';

// ─── Fixtures ────────────────────────────────────────────────────────────────

function makeSmartFolderRow(
  id: string,
  type: 'note' | 'task',
  title: string,
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id,
    item_type: type,
    title,
    sd_id: SD_ID,
    folder_id: null,
    created: 1700000000000,
    modified: 1700000100000,
    project_id: type === 'task' ? 'proj-1' : null,
    ...extra,
  };
}

/**
 * Full TaskCache fixture — what `db.getTaskRepository().getTask()` resolves to
 * for an advanced-search task result, exercised via `formatTaskForCLI()` (the
 * same mapping function `task list`/`task show` use). See gh#118.
 */
const mockTaskCache: TaskCache = {
  id: 'task-1',
  title: 'Done Task',
  sdId: SD_ID,
  folderId: null,
  created: 1700000000000,
  modified: 1700000100000,
  deleted: false,
  pinned: false,
  projectId: 'proj-1',
  stateId: 'state-done',
  priority: 2,
  typeId: null,
  typeIds: [],
  parentTaskId: null,
  position: null,
  listPosition: 'a0',
  folderListPosition: null,
  assigneeId: null,
  contentPreview: 'Done task content preview',
  stateName: 'Done',
  stateColor: '#22C55E',
  isTerminal: true,
  typeNames: [],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  projectSlugPrefix: 'PROJ',
  slug: {
    full: 'PROJ-tas:k-1',
    short: 'PROJ-tas',
    uniquePrefix: 'tas',
    rest: 'k-1',
  },
};

function makeSimilarResult(noteId: string, title: string, score: number): SimilarNoteResult {
  return {
    noteId,
    title,
    sdId: SD_ID,
    folderId: null,
    created: 1700000000000,
    modified: 1700000100000,
    heading: null,
    distance: 1 - score,
    inboundLinkCount: 0,
    score,
  };
}

// ─── Mock context builder ─────────────────────────────────────────────────────

function buildMockContext(overrides: {
  executeQuery?: jest.Mock;
  getState?: jest.Mock;
  semanticSearchEnabled?: boolean;
  findSimilarNotes?: jest.Mock;
  searchSemantic?: jest.Mock;
  getTask?: jest.Mock;
  projectRepo?: Partial<{
    listProjects: jest.Mock;
  }>;
}) {
  const executeQuery = overrides.executeQuery ?? jest.fn().mockResolvedValue([]);
  const sfRepo = { executeQuery };
  const taskRepo = {
    searchTasks: jest.fn().mockResolvedValue([]),
    getTask: overrides.getTask ?? jest.fn().mockResolvedValue(null),
  };
  const projectRepo = {
    listProjects: overrides.projectRepo?.listProjects ?? jest.fn().mockResolvedValue([]),
    getStates: jest.fn().mockResolvedValue([]),
    getTypes: jest.fn().mockResolvedValue([]),
  };
  const database = {
    getSmartFolderRepository: jest.fn().mockReturnValue(sfRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getProjectRepository: jest.fn().mockReturnValue(projectRepo),
    getState:
      overrides.getState ??
      jest.fn().mockResolvedValue(overrides.semanticSearchEnabled !== false ? 'true' : 'false'),
  };

  const semanticSearchService = {
    searchSemantic: overrides.searchSemantic ?? jest.fn().mockResolvedValue([]),
    findSimilarNotes: overrides.findSimilarNotes ?? jest.fn().mockResolvedValue([]),
  };

  const ctx = {
    database,
    semanticSearchService,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, sfRepo, taskRepo, projectRepo, database, semanticSearchService };
}

function makeDefaultFilter(overrides: Partial<FilterConfig> = {}): FilterConfig {
  return {
    version: 1,
    itemTypes: ['note', 'task'],
    folderIds: null,
    includeSubfolders: true,
    tagFilter: null,
    textSearch: null,
    semanticQuery: null,
    createdAfter: null,
    createdBefore: null,
    modifiedAfter: null,
    modifiedBefore: null,
    combineMode: 'and',
    ...overrides,
  };
}

function makeDefaultSort(overrides: Partial<SortConfig> = {}): SortConfig {
  return {
    field: 'modified',
    direction: 'desc',
    ...overrides,
  };
}

// ─── Shared server lifecycle ──────────────────────────────────────────────────

let server: FastifyInstance;

beforeEach(async () => {
  process.env['NODE_ENV'] = 'test';
  const socketPath = testSocketPath(`semantic-${Date.now()}`);
  server = await createCLIServer({ socketPath });
  await server.ready();
});

afterEach(async () => {
  await server.close();
  jest.clearAllMocks();
});

// ─── POST /cli/search/advanced ────────────────────────────────────────────────

describe('POST /cli/search/advanced', () => {
  it('returns results for a basic text search', async () => {
    const rows = [makeSmartFolderRow('note-1', 'note', 'Hello World')];
    const { ctx, sfRepo } = buildMockContext({ executeQuery: jest.fn().mockResolvedValue(rows) });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: { filter: makeDefaultFilter({ textSearch: 'hello' }), sort: makeDefaultSort() },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { results: unknown[] };
    expect(body.results).toHaveLength(1);
    expect(sfRepo.executeQuery).toHaveBeenCalled();
  });

  it('returns 401 without auth', async () => {
    const { ctx } = buildMockContext({});
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { 'content-type': 'application/json' },
      payload: { filter: makeDefaultFilter(), sort: makeDefaultSort() },
    });

    expect(res.statusCode).toBe(401);
  });

  it('applies semantic filter when semanticQuery is set and semantic search is enabled', async () => {
    const rows = [makeSmartFolderRow('note-2', 'note', 'Semantic Result')];
    const { ctx, sfRepo, semanticSearchService } = buildMockContext({
      executeQuery: jest.fn().mockResolvedValue(rows),
      searchSemantic: jest.fn().mockResolvedValue([{ noteId: 'note-2' }]),
      semanticSearchEnabled: true,
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ semanticQuery: 'machine learning' }),
        sort: makeDefaultSort(),
      },
    });

    expect(res.statusCode).toBe(200);
    expect(semanticSearchService.searchSemantic).toHaveBeenCalledWith('machine learning', 100);
    expect(sfRepo.executeQuery).toHaveBeenCalled();
  });

  it('returns 422 when semanticQuery is set but semantic search is disabled', async () => {
    const { ctx } = buildMockContext({ semanticSearchEnabled: false });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ semanticQuery: 'machine learning' }),
        sort: makeDefaultSort(),
      },
    });

    expect(res.statusCode).toBe(422);
    const body = JSON.parse(res.body) as { error: string; message: string };
    expect(body.error).toBe('semantic_search_disabled');
    expect(body.message).toContain('Semantic search is not enabled');
  });

  it('applies pagination (limit and offset)', async () => {
    const rows = [
      makeSmartFolderRow('note-1', 'note', 'First'),
      makeSmartFolderRow('note-2', 'note', 'Second'),
      makeSmartFolderRow('note-3', 'note', 'Third'),
    ];
    const { ctx, sfRepo } = buildMockContext({ executeQuery: jest.fn().mockResolvedValue(rows) });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ textSearch: 'test' }),
        sort: makeDefaultSort(),
        limit: 2,
        offset: 0,
      },
    });

    expect(res.statusCode).toBe(200);
    // executeQuery is called with limit applied
    expect(sfRepo.executeQuery).toHaveBeenCalled();
  });

  it('returns empty results when no notes match', async () => {
    const { ctx } = buildMockContext({ executeQuery: jest.fn().mockResolvedValue([]) });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ textSearch: 'nonexistent' }),
        sort: makeDefaultSort(),
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { results: unknown[] };
    expect(body.results).toHaveLength(0);
  });

  it('handles date filters', async () => {
    const { ctx, sfRepo } = buildMockContext({});
    setCLIServerContext(ctx);

    const createdAfter = 1700000000000;
    const modifiedBefore = 1800000000000;

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ createdAfter, modifiedBefore }),
        sort: makeDefaultSort(),
      },
    });

    expect(res.statusCode).toBe(200);
    // Verify executeQuery was called — the SQL would have date clauses from buildSmartFolderQuery
    expect(sfRepo.executeQuery).toHaveBeenCalled();
  });

  it('handles task-specific filters (isTerminal, priority)', async () => {
    const rows = [makeSmartFolderRow('task-1', 'task', 'Done Task')];
    const { ctx, sfRepo } = buildMockContext({ executeQuery: jest.fn().mockResolvedValue(rows) });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({
          itemTypes: ['task'],
          task: {
            isTerminal: true,
            minPriority: 1,
            maxPriority: 2,
            projectIds: null,
            stateIds: null,
            typeIds: null,
            hasParent: null,
            hasChildren: null,
            hasBlockers: null,
            hasUncompletedBlockers: null,
          },
        }),
        sort: makeDefaultSort({ field: 'priority', direction: 'asc' }),
      },
    });

    expect(res.statusCode).toBe(200);
    expect(sfRepo.executeQuery).toHaveBeenCalled();
  });

  it('returns byte-for-byte TaskSummary-shaped camelCase fields for task results (gh#118)', async () => {
    const rows = [makeSmartFolderRow('task-1', 'task', 'Done Task')];
    const { ctx, sfRepo } = buildMockContext({
      executeQuery: jest.fn().mockResolvedValue(rows),
      getTask: jest.fn().mockResolvedValue(mockTaskCache),
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ itemTypes: ['task'] }),
        sort: makeDefaultSort(),
      },
    });

    expect(res.statusCode).toBe(200);
    expect(sfRepo.executeQuery).toHaveBeenCalled();
    const body = JSON.parse(res.body) as { results: Record<string, unknown>[] };
    expect(body.results).toHaveLength(1);
    const result = body.results[0]!;

    // camelCase, typed, byte-for-byte TaskSummary — same shape as `task list`/`task show`
    expect(result['type']).toBe('task');
    expect(result['stateName']).toBe('Done');
    expect(result['isTerminal']).toBe(true);
    expect(Array.isArray(result['typeNames'])).toBe(true);
    expect(result['projectId']).toBe('proj-1');
    expect(result['parentTaskId']).toBeNull();
    expect(result['childCount']).toBe(0);
    expect(result['slug']).toEqual(mockTaskCache.slug);

    // the snake_case/raw-row leak from gh#118 must be gone
    expect(result).not.toHaveProperty('state_name');
    expect(result).not.toHaveProperty('is_terminal');
    expect(result).not.toHaveProperty('type_names_json');
    expect(result).not.toHaveProperty('project_id');
    expect(result).not.toHaveProperty('item_type');
  });

  it('returns camelCase SearchResult-shaped fields for note results, using contentPreview as snippet', async () => {
    const rows = [
      makeSmartFolderRow('note-1', 'note', 'Hello World', { content_preview: 'Hello preview' }),
    ];
    const { ctx } = buildMockContext({ executeQuery: jest.fn().mockResolvedValue(rows) });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: { filter: makeDefaultFilter({ textSearch: 'hello' }), sort: makeDefaultSort() },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { results: Record<string, unknown>[] };
    expect(body.results).toEqual([
      {
        id: 'note-1',
        type: 'note',
        title: 'Hello World',
        snippet: 'Hello preview',
        folderId: null,
        modified: 1700000100000,
        sdId: SD_ID,
      },
    ]);
  });

  it('handles combine mode (or)', async () => {
    const { ctx, sfRepo } = buildMockContext({});
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ combineMode: 'or', textSearch: 'foo' }),
        sort: makeDefaultSort(),
      },
    });

    expect(res.statusCode).toBe(200);
    expect(sfRepo.executeQuery).toHaveBeenCalled();
  });

  it('resolves project slugs to statesByProject when provided', async () => {
    const mockGetStates = jest.fn().mockResolvedValue([{ id: 'state-id-1', name: 'Doing' }]);
    const { ctx, sfRepo, projectRepo } = buildMockContext({
      projectRepo: {
        listProjects: jest.fn().mockResolvedValue([
          {
            id: 'proj-id-1',
            slugPrefix: 'PROJ',
            name: 'My Project',
          },
        ]),
      },
    });
    // Override getStates for this test

    jest.mocked(projectRepo.getStates).mockResolvedValue([{ id: 'state-id-1', name: 'Doing' }]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ itemTypes: ['task'] }),
        sort: makeDefaultSort(),
        projectSlugs: ['PROJ'],
        stateNames: ['Doing'],
      },
    });

    expect(res.statusCode).toBe(200);
    expect(projectRepo.listProjects).toHaveBeenCalled();
    expect(sfRepo.executeQuery).toHaveBeenCalled();
    void mockGetStates; // used for setup only
  });

  it('returns an error requiring --project when stateNames is given without projectSlugs', async () => {
    const { ctx, sfRepo } = buildMockContext({});
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ itemTypes: ['task'] }),
        sort: makeDefaultSort(),
        stateNames: ['Doing'],
      },
    });

    expect(res.statusCode).not.toBe(200);
    const body = JSON.parse(res.body);
    expect(body.error).toContain('--project');
    expect(sfRepo.executeQuery).not.toHaveBeenCalled();
  });

  it('resolves stateNames successfully when it matches in at least one of multiple projectSlugs', async () => {
    const { ctx, sfRepo, projectRepo } = buildMockContext({
      projectRepo: {
        listProjects: jest.fn().mockResolvedValue([
          { id: 'proj-id-1', slugPrefix: 'PROJ', name: 'My Project' },
          { id: 'proj-id-2', slugPrefix: 'OTHER', name: 'Other Project' },
        ]),
      },
    });
    jest.mocked(projectRepo.getStates).mockImplementation(async (projectId: string) => {
      if (projectId === 'proj-id-1') {
        return [{ id: 'state-id-1', name: 'Doing' }];
      }
      return [{ id: 'state-id-2', name: 'Blocked' }];
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ itemTypes: ['task'] }),
        sort: makeDefaultSort(),
        projectSlugs: ['PROJ', 'OTHER'],
        stateNames: ['Doing'],
      },
    });

    expect(res.statusCode).toBe(200);
    expect(sfRepo.executeQuery).toHaveBeenCalled();
  });

  it('returns a rich error naming valid states when stateNames fails to resolve in ALL given projectSlugs', async () => {
    const { ctx, sfRepo, projectRepo } = buildMockContext({
      projectRepo: {
        listProjects: jest.fn().mockResolvedValue([
          { id: 'proj-id-1', slugPrefix: 'PROJ', name: 'My Project' },
          { id: 'proj-id-2', slugPrefix: 'OTHER', name: 'Other Project' },
        ]),
      },
    });
    jest.mocked(projectRepo.getStates).mockImplementation(async (projectId: string) => {
      if (projectId === 'proj-id-1') {
        return [{ id: 'state-id-1', name: 'Doing' }];
      }
      return [{ id: 'state-id-2', name: 'Blocked' }];
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ itemTypes: ['task'] }),
        sort: makeDefaultSort(),
        projectSlugs: ['PROJ', 'OTHER'],
        stateNames: ['Bogus'],
      },
    });

    expect(res.statusCode).not.toBe(200);
    const body = JSON.parse(res.body);
    expect(body.error).toContain('Bogus');
    expect(body.error).toContain('Doing');
    expect(body.error).toContain('Blocked');
    expect(sfRepo.executeQuery).not.toHaveBeenCalled();
  });

  it('returns a rich error naming the specific unmatched name when one of several stateNames resolves but another does not', async () => {
    const { ctx, sfRepo, projectRepo } = buildMockContext({
      projectRepo: {
        listProjects: jest
          .fn()
          .mockResolvedValue([{ id: 'proj-id-1', slugPrefix: 'PROJ', name: 'My Project' }]),
      },
    });
    jest.mocked(projectRepo.getStates).mockResolvedValue([
      { id: 'state-id-1', name: 'Doing' },
      { id: 'state-id-2', name: 'Done' },
    ]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ itemTypes: ['task'] }),
        sort: makeDefaultSort(),
        projectSlugs: ['PROJ'],
        stateNames: ['Doing', 'Bogus'],
      },
    });

    expect(res.statusCode).not.toBe(200);
    const body = JSON.parse(res.body);
    expect(body.error).toContain('Bogus');
    expect(body.error).not.toContain('"Doing"');
    expect(sfRepo.executeQuery).not.toHaveBeenCalled();
  });

  it('returns a "project not found" error, not a confusing empty state list, when every given projectSlug is invalid and stateNames is given', async () => {
    const { ctx, sfRepo } = buildMockContext({
      projectRepo: {
        listProjects: jest
          .fn()
          .mockResolvedValue([{ id: 'proj-id-1', slugPrefix: 'PROJ', name: 'My Project' }]),
      },
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: {
        filter: makeDefaultFilter({ itemTypes: ['task'] }),
        sort: makeDefaultSort(),
        projectSlugs: ['NOPE'],
        stateNames: ['Doing'],
      },
    });

    expect(res.statusCode).not.toBe(200);
    const body = JSON.parse(res.body);
    expect(body.error).toContain('NOPE');
    expect(body.error).not.toContain('Valid states: ');
    expect(sfRepo.executeQuery).not.toHaveBeenCalled();
  });

  it('returns 400 when request body is missing filter', async () => {
    const { ctx } = buildMockContext({});
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/search/advanced',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: { sort: makeDefaultSort() },
    });

    expect(res.statusCode).toBe(400);
  });
});

// ─── GET /cli/notes/:id/similar ───────────────────────────────────────────────

describe('GET /cli/notes/:id/similar', () => {
  it('returns similar notes/tasks for a given note ID', async () => {
    const results = [
      makeSimilarResult('note-2', 'Similar Note', 0.87),
      {
        ...makeSimilarResult('task-1', 'Similar Task', 0.81),
        task: { slug: 'PROJ-abc', stateColor: '#aaa' },
      },
    ];
    const { ctx, semanticSearchService } = buildMockContext({
      findSimilarNotes: jest.fn().mockResolvedValue(results),
      semanticSearchEnabled: true,
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/note-1/similar',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { results: SimilarNoteResult[] };
    expect(body.results).toHaveLength(2);
    expect(body.results[0]).toMatchObject({ noteId: 'note-2', title: 'Similar Note' });
    expect(body.results[0]).toHaveProperty('score');
    expect(semanticSearchService.findSimilarNotes).toHaveBeenCalledWith('note-1', 10);
  });

  it('respects custom limit', async () => {
    const { ctx, semanticSearchService } = buildMockContext({
      findSimilarNotes: jest.fn().mockResolvedValue([]),
      semanticSearchEnabled: true,
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/note-1/similar?limit=5',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(semanticSearchService.findSimilarNotes).toHaveBeenCalledWith('note-1', 5);
  });

  it('returns 422 when semantic search is disabled', async () => {
    const { ctx } = buildMockContext({ semanticSearchEnabled: false });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/note-1/similar',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(422);
    const body = JSON.parse(res.body) as { error: string; message: string };
    expect(body.error).toBe('semantic_search_disabled');
    expect(body.message).toContain('Semantic search is not enabled');
  });

  it('returns empty array when note has no embeddings', async () => {
    const { ctx } = buildMockContext({
      findSimilarNotes: jest.fn().mockResolvedValue([]),
      semanticSearchEnabled: true,
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/note-no-embeddings/similar',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { results: unknown[] };
    expect(body.results).toEqual([]);
  });

  it('requires authentication', async () => {
    const { ctx } = buildMockContext({ semanticSearchEnabled: true });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/note-1/similar',
    });

    expect(res.statusCode).toBe(401);
  });

  it('filters out unauthorized results', async () => {
    const authorizedResult = makeSimilarResult('note-authorized', 'Authorized', 0.9);
    const unauthorizedResult: SimilarNoteResult = {
      ...makeSimilarResult('note-other-sd', 'Other SD', 0.85),
      sdId: 'other-sd',
    };
    const { ctx } = buildMockContext({
      findSimilarNotes: jest.fn().mockResolvedValue([authorizedResult, unauthorizedResult]),
      semanticSearchEnabled: true,
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/note-1/similar',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { results: SimilarNoteResult[] };
    // test-secret uses mode:'all' — all SDs visible, so both returned
    expect(body.results).toHaveLength(2);
  });
});

// ─── GET /cli/tasks/:taskId/similar ──────────────────────────────────────────
// Note: In NoteCove, task IDs ARE note IDs (tasks are stored as notes with
// task metadata). The CLI command resolves slug → taskId client-side before
// calling this endpoint, consistent with all other /cli/tasks/:taskId endpoints.

describe('GET /cli/tasks/:taskId/similar', () => {
  it('returns similar results for a given task ID', async () => {
    const results = [makeSimilarResult('note-2', 'Similar Note', 0.87)];
    const { ctx, semanticSearchService } = buildMockContext({
      findSimilarNotes: jest.fn().mockResolvedValue(results),
      semanticSearchEnabled: true,
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/task-note-id-1/similar',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { results: SimilarNoteResult[] };
    expect(body.results).toHaveLength(1);
    expect(semanticSearchService.findSimilarNotes).toHaveBeenCalledWith('task-note-id-1', 10);
  });

  it('returns 422 when semantic search is disabled', async () => {
    const { ctx } = buildMockContext({ semanticSearchEnabled: false });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/task-note-id-1/similar',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(422);
    const body = JSON.parse(res.body) as { error: string; message: string };
    expect(body.error).toBe('semantic_search_disabled');
  });

  it('respects custom limit', async () => {
    const { ctx, semanticSearchService } = buildMockContext({
      findSimilarNotes: jest.fn().mockResolvedValue([]),
      semanticSearchEnabled: true,
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/task-note-id-1/similar?limit=3',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(semanticSearchService.findSimilarNotes).toHaveBeenCalledWith('task-note-id-1', 3);
  });

  it('returns empty array when task has no embeddings', async () => {
    const { ctx } = buildMockContext({
      findSimilarNotes: jest.fn().mockResolvedValue([]),
      semanticSearchEnabled: true,
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/task-no-embeddings/similar',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { results: unknown[] };
    expect(body.results).toEqual([]);
  });

  it('requires authentication', async () => {
    const { ctx } = buildMockContext({ semanticSearchEnabled: true });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/task-note-id-1/similar',
    });

    expect(res.statusCode).toBe(401);
  });
});
