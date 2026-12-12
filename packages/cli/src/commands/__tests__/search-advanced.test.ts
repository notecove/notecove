/**
 * Tests for the enhanced `notecove search` command advanced flags.
 *
 * When any advanced flag is used (--semantic, date filters, task filters, etc.),
 * the command calls client.searchAdvanced() instead of client.search().
 * When no advanced flags are used, it falls back to client.search() (backward compat).
 */
import { createSearchCommand } from '../search.js';
import * as utils from '../../utils/index.js';
import { createMockAPIClient } from '../../__tests__/test-utils.js';
import type { Command } from 'commander';

jest.mock('../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

const MOCK_CONFIG = {
  version: 2,
  profileId: 'test',
  scope: {
    projects: { mode: 'all', allowedSlugs: [] },
    storage: { mode: 'all' },
  },
  sharedSecret: 'secret',
  projectSlugPrefix: 'TEST',
};

/**
 * Builds a note result in the shape /cli/search/advanced now returns (gh#118):
 * camelCase, typed fields — same narrow SearchResult shape the legacy path
 * uses for notes. Task results are the full TaskSummary shape (see
 * makeAdvancedTaskResult below), not this helper.
 */
function makeAdvancedResult(id: string, title: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    type: 'note',
    title,
    snippet: title,
    sdId: 'sd-1',
    folderId: null,
    modified: 1700000100000,
    ...extra,
  };
}

/**
 * Builds a task result in the shape /cli/search/advanced now returns for
 * tasks (gh#118 fix): byte-for-byte TaskSummary, same as `task list`/`task
 * show --json`, plus `type: 'task'`.
 */
function makeAdvancedTaskResult(id: string, title: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    type: 'task',
    title,
    sdId: 'sd-1',
    folderId: null,
    created: 1700000000000,
    modified: 1700000100000,
    deleted: false,
    pinned: false,
    projectId: 'proj-1',
    stateId: 'state-1',
    priority: 3,
    typeId: null,
    typeIds: [],
    parentTaskId: null,
    position: null,
    listPosition: 'a0',
    folderListPosition: null,
    assigneeId: null,
    contentPreview: title,
    stateName: 'Doing',
    stateColor: '#3B82F6',
    isTerminal: false,
    typeNames: [],
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    discoveredFromCount: 0,
    commentCount: 0,
    projectSlugPrefix: 'TEST',
    slug: {
      full: 'TEST-abc:def0123456789abcdef01',
      short: 'TEST-abc',
      uniquePrefix: 'abc',
      rest: 'def0123456789abcdef01',
    },
    ...extra,
  };
}

describe('search command — advanced flags', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let cmd: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    cmd = createSearchCommand();

    mockClient = createMockAPIClient({
      search: jest.fn().mockResolvedValue([]),
      searchAdvanced: jest.fn().mockResolvedValue({ results: [] }),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: MOCK_CONFIG,
      path: '/path/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  // ─── Backward compatibility ────────────────────────────────────────────────

  it('uses client.search() when no advanced flags are set', async () => {
    await cmd.parseAsync(['node', 'test', 'hello world']);

    expect(mockClient.search).toHaveBeenCalledWith('hello world', expect.any(Object));
    expect(mockClient.searchAdvanced).not.toHaveBeenCalled();
  });

  // ─── Semantic flag ─────────────────────────────────────────────────────────

  it('uses client.searchAdvanced() when --semantic flag is set', async () => {
    mockClient.searchAdvanced.mockResolvedValue({ results: [] });

    await cmd.parseAsync(['node', 'test', 'my query', '--semantic']);

    expect(mockClient.search).not.toHaveBeenCalled();
    expect(mockClient.searchAdvanced).toHaveBeenCalled();

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [
      Record<string, unknown>,
      Record<string, unknown>,
      unknown,
    ];
    expect(filter.semanticQuery).toBe('my query');
    expect(filter.textSearch).toBeNull();
  });

  it('shows score in output when --semantic flag is used', async () => {
    mockClient.searchAdvanced.mockResolvedValue({
      results: [makeAdvancedResult('note-1', 'Semantic Result', { score: 0.92 })],
    });

    await cmd.parseAsync(['node', 'test', 'my query', '--semantic']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toMatch(/Semantic Result/);
    expect(output).toMatch(/0\.9[0-9]/); // score shown
  });

  // ─── Date filters ──────────────────────────────────────────────────────────

  it('passes --created-after as epoch ms in filter', async () => {
    await cmd.parseAsync(['node', 'test', 'query', '--created-after', '2024-01-15']);

    expect(mockClient.searchAdvanced).toHaveBeenCalled();
    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    // 2024-01-15 00:00:00 UTC in ms
    expect(typeof filter.createdAfter).toBe('number');
    expect(filter.createdAfter).toBe(new Date('2024-01-15').getTime());
  });

  it('passes --modified-before as epoch ms in filter', async () => {
    await cmd.parseAsync(['node', 'test', 'query', '--modified-before', '2025-06-01']);

    expect(mockClient.searchAdvanced).toHaveBeenCalled();
    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect(filter.modifiedBefore).toBe(new Date('2025-06-01').getTime());
  });

  // ─── Tag filters ───────────────────────────────────────────────────────────

  it('passes --tag into tagFilter.includeTagNames', async () => {
    await cmd.parseAsync(['node', 'test', 'query', '--tag', 'important', '--tag', 'work']);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect((filter.tagFilter as Record<string, unknown>).includeTagNames).toEqual([
      'important',
      'work',
    ]);
  });

  it('passes --exclude-tag into tagFilter.excludeTagNames', async () => {
    await cmd.parseAsync(['node', 'test', 'query', '--exclude-tag', 'archive']);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect((filter.tagFilter as Record<string, unknown>).excludeTagNames).toEqual(['archive']);
  });

  // ─── Combine mode ──────────────────────────────────────────────────────────

  it('passes --combine or to combineMode', async () => {
    await cmd.parseAsync(['node', 'test', 'query', '--tag', 'a', '--combine', 'or']);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect(filter.combineMode).toBe('or');
  });

  // ─── Item type ─────────────────────────────────────────────────────────────

  it('filters itemTypes to notes only when --type notes', async () => {
    await cmd.parseAsync(['node', 'test', 'query', '--type', 'notes', '--tag', 'x']);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect(filter.itemTypes).toEqual(['note']);
  });

  it('filters itemTypes to tasks only when --type tasks', async () => {
    await cmd.parseAsync(['node', 'test', 'query', '--type', 'tasks', '--tag', 'x']);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect(filter.itemTypes).toEqual(['task']);
  });

  // ─── Sort options ──────────────────────────────────────────────────────────

  it('passes --sort and --sort-dir to sort config', async () => {
    await cmd.parseAsync([
      'node',
      'test',
      'query',
      '--tag',
      'x',
      '--sort',
      'created',
      '--sort-dir',
      'asc',
    ]);

    const [, sort] = mockClient.searchAdvanced.mock.calls[0] as [
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect(sort.field).toBe('created');
    expect(sort.direction).toBe('asc');
  });

  // ─── Task-specific filters ─────────────────────────────────────────────────

  it('passes --terminal to task.isTerminal', async () => {
    await cmd.parseAsync(['node', 'test', 'query', '--terminal', '--tag', 'x']);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect((filter.task as Record<string, unknown>).isTerminal).toBe(true);
  });

  it('passes --active to task.isTerminal false', async () => {
    await cmd.parseAsync(['node', 'test', 'query', '--active', '--tag', 'x']);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect((filter.task as Record<string, unknown>).isTerminal).toBe(false);
  });

  it('passes --min-priority and --max-priority to task filter', async () => {
    await cmd.parseAsync([
      'node',
      'test',
      'q',
      '--terminal',
      '--min-priority',
      '2',
      '--max-priority',
      '4',
    ]);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    const task = filter.task as Record<string, unknown>;
    expect(task.minPriority).toBe(2);
    expect(task.maxPriority).toBe(4);
  });

  it('passes --project slugs to searchAdvanced options', async () => {
    await cmd.parseAsync([
      'node',
      'test',
      'q',
      '--terminal',
      '--project',
      'PROJ',
      '--project',
      'OTHER',
    ]);

    const [, , options] = mockClient.searchAdvanced.mock.calls[0] as [
      unknown,
      unknown,
      Record<string, unknown>,
    ];
    expect(options.projectSlugs).toEqual(['PROJ', 'OTHER']);
  });

  it('passes --state names as a top-level stateNames option, not nested in the task filter', async () => {
    await cmd.parseAsync([
      'node',
      'test',
      'q',
      '--terminal',
      '--project',
      'PROJ',
      '--state',
      'In Progress',
      '--state',
      'Todo',
    ]);

    const [filter, , options] = mockClient.searchAdvanced.mock.calls[0] as [
      Record<string, unknown>,
      unknown,
      Record<string, unknown>,
    ];
    expect(options.stateNames).toEqual(['In Progress', 'Todo']);
    const task = filter.task as Record<string, unknown>;
    expect(task.stateNames).toBeUndefined();
  });

  it('passes --task-type names as a top-level taskTypeNames option, not nested in the task filter', async () => {
    await cmd.parseAsync([
      'node',
      'test',
      'q',
      '--terminal',
      '--task-type',
      'Bug',
      '--task-type',
      'Feature',
    ]);

    const [filter, , options] = mockClient.searchAdvanced.mock.calls[0] as [
      Record<string, unknown>,
      unknown,
      Record<string, unknown>,
    ];
    expect(options.taskTypeNames).toEqual(['Bug', 'Feature']);
    const task = filter.task as Record<string, unknown>;
    expect(task.typeNames).toBeUndefined();
  });

  it('surfaces a server error requiring --project when --state is given without --project', async () => {
    mockClient.searchAdvanced.mockRejectedValue(
      new Error('Request failed: 400 {"error":"--state requires --project to be specified"}')
    );

    await expect(cmd.parseAsync(['node', 'test', 'q', '--state', 'Doing'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('--state requires --project')
    );
  });

  // ─── Boolean task filters ──────────────────────────────────────────────────

  it('passes --has-parent to task filter hasParent true', async () => {
    await cmd.parseAsync(['node', 'test', 'q', '--terminal', '--has-parent']);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect((filter.task as Record<string, unknown>).hasParent).toBe(true);
  });

  it('passes --no-parent to task filter hasParent false', async () => {
    await cmd.parseAsync(['node', 'test', 'q', '--terminal', '--no-parent']);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect((filter.task as Record<string, unknown>).hasParent).toBe(false);
  });

  it('passes --has-children to task filter hasChildren true', async () => {
    await cmd.parseAsync(['node', 'test', 'q', '--terminal', '--has-children']);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect((filter.task as Record<string, unknown>).hasChildren).toBe(true);
  });

  it('passes --has-blockers to task filter hasBlockers true', async () => {
    await cmd.parseAsync(['node', 'test', 'q', '--terminal', '--has-blockers']);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect((filter.task as Record<string, unknown>).hasBlockers).toBe(true);
  });

  it('passes --has-uncompleted-blockers to task filter', async () => {
    await cmd.parseAsync(['node', 'test', 'q', '--terminal', '--has-uncompleted-blockers']);

    const [filter] = mockClient.searchAdvanced.mock.calls[0] as [Record<string, unknown>];
    expect((filter.task as Record<string, unknown>).hasUncompletedBlockers).toBe(true);
  });

  // ─── Output ────────────────────────────────────────────────────────────────

  it('outputs JSON when --json is used with advanced search', async () => {
    mockClient.searchAdvanced.mockResolvedValue({
      results: [makeAdvancedResult('note-1', 'Test Note')],
    });

    await cmd.parseAsync(['node', 'test', 'query', '--semantic', '--json']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    const parsed = JSON.parse(output) as unknown[];
    expect(Array.isArray(parsed)).toBe(true);
  });

  it('shows "No results" message when advanced search returns empty', async () => {
    mockClient.searchAdvanced.mockResolvedValue({ results: [] });

    await cmd.parseAsync(['node', 'test', 'nothing here', '--semantic']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toMatch(/no results/i);
  });

  it('handles semantic_search_disabled error gracefully', async () => {
    const err = new Error('semantic_search_disabled');
    mockClient.searchAdvanced.mockRejectedValue(err);

    await expect(cmd.parseAsync(['node', 'test', 'query', '--semantic'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  // ─── Pagination ────────────────────────────────────────────────────────────

  it('passes --limit and --offset to searchAdvanced options', async () => {
    await cmd.parseAsync(['node', 'test', 'q', '--semantic', '--limit', '10', '--offset', '20']);

    const [, , options] = mockClient.searchAdvanced.mock.calls[0] as [
      unknown,
      unknown,
      Record<string, unknown>,
    ];
    expect(options.limit).toBe(10);
    expect(options.offset).toBe(20);
  });

  // ─── Full ID display ───────────────────────────────────────────────────────

  it('shows full note ID (not truncated to 8 chars) in advanced search text output', async () => {
    const fullNoteId = 'abcdef0123456789abcdef01';
    mockClient.searchAdvanced.mockResolvedValue({
      results: [makeAdvancedResult(fullNoteId, 'My Note')],
    });

    await cmd.parseAsync(['node', 'test', 'query', '--semantic']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain(fullNoteId);
  });

  it('shows full task slug (not raw ID) in advanced search text output', async () => {
    const taskId = 'abcdef0123456789abcdef01';
    const taskResult = makeAdvancedTaskResult(taskId, 'My Task');
    mockClient.searchAdvanced.mockResolvedValue({ results: [taskResult] });

    await cmd.parseAsync(['node', 'test', 'query', '--semantic']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain((taskResult.slug as { full: string }).full);
  });
});
