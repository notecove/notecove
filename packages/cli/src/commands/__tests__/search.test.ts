import { searchCommand, createSearchCommand } from '../search.js';
import * as utils from '../../utils/index.js';
import type { APIClient } from '../../client/api-client.js';

// Mock dependencies
jest.mock('../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('search command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    // Mock client
    mockClient = {
      search: jest
        .fn<ReturnType<APIClient['search']>, Parameters<APIClient['search']>>()
        .mockResolvedValue([]),
    };

    // Mock utils
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: {
        version: 2,
        profileId: 'test',
        scope: {
          projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
          storage: { mode: 'none' },
        },
        sharedSecret: 'secret',
        projectSlugPrefix: 'TEST',
      },
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    // Spy on console methods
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

  it('should filter by tasks only', async () => {
    const mockResults = [
      {
        id: 'task-1',
        type: 'task' as const,
        title: 'Test Task',
        snippet: 'This is a test task',
        folderId: null,
        modified: Date.now(),
        sdId: 'sd-1',
      },
    ];

    mockClient.search.mockResolvedValue(mockResults);

    await searchCommand.parseAsync(['node', 'test', 'test', '--type', 'tasks']);

    expect(mockClient.search).toHaveBeenCalledWith('test', {
      type: 'tasks',
      limit: 50,
      offset: 0,
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('[Task]'));
  });

  it('should output JSON when --json flag is used', async () => {
    const modifiedTime = Date.now();
    const mockResults = [
      {
        id: 'note-1',
        type: 'note' as const,
        title: 'Test Note',
        snippet: 'Snippet',
        folderId: null,
        modified: modifiedTime,
        sdId: 'sd-1',
      },
    ];

    mockClient.search.mockResolvedValue(mockResults);

    await searchCommand.parseAsync(['node', 'test', 'test', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "note-1"'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"type": "note"'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"folderId": null'));
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining(`"modified": ${modifiedTime}`)
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"sdId": "sd-1"'));
  });

  it('should output slug field for task results in --json output', async () => {
    const mockResults = [
      {
        id: 'task-1',
        type: 'task' as const,
        title: 'Test Task',
        snippet: 'Snippet',
        folderId: null,
        modified: Date.now(),
        sdId: 'sd-1',
        slug: { full: 'TEST-abc:def', short: 'TEST-abc', uniquePrefix: 'abc', rest: 'def' },
      },
    ];

    mockClient.search.mockResolvedValue(mockResults);

    await searchCommand.parseAsync(['node', 'test', 'test', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"short": "TEST-abc"'));
  });

  it('should handle errors gracefully', async () => {
    mockClient.search.mockRejectedValue(new Error('Search failed'));

    await expect(searchCommand.parseAsync(['node', 'test', 'test'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Search failed');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should combine all filters', async () => {
    mockClient.search.mockResolvedValue([]);

    await searchCommand.parseAsync([
      'node',
      'test',
      'query',
      '--type',
      'tasks',
      '--folder',
      'folder-abc',
      '--limit',
      '25',
    ]);

    expect(mockClient.search).toHaveBeenCalledWith('query', {
      type: 'tasks',
      folderId: 'folder-abc',
      limit: 25,
      offset: 0,
    });
  });

  it('should include pagination note in --json-format output', async () => {
    const cmd = createSearchCommand();
    await cmd.parseAsync(['node', 'test', '--json-format']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toMatch(/paginate|--offset/i);
  });

  it('should document the real basic-search field set in --json-format output', async () => {
    const cmd = createSearchCommand();
    await cmd.parseAsync(['node', 'test', '--json-format']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toMatch(/folderId/);
    expect(output).toMatch(/modified/);
    expect(output).toMatch(/sdId/);
    expect(output).toMatch(/slug/);
    // `score` doesn't exist on the basic search path — only --semantic/advanced search has it.
    expect(output).not.toMatch(/^\s*score\s+number/m);
  });

  it('command description should mention default limit', () => {
    const cmd = createSearchCommand();
    expect(cmd.description()).toMatch(/limit.*50|50.*limit/i);
  });

  it('should pass --offset to client.search', async () => {
    const cmd = createSearchCommand();
    mockClient.search.mockResolvedValue([]);

    await cmd.parseAsync(['node', 'test', 'query', '--offset', '50']);

    expect(mockClient.search).toHaveBeenCalledWith(
      'query',
      expect.objectContaining({ offset: 50 })
    );
  });

  it('should default offset to 0', async () => {
    const cmd = createSearchCommand();
    mockClient.search.mockResolvedValue([]);

    await cmd.parseAsync(['node', 'test', 'query']);

    expect(mockClient.search).toHaveBeenCalledWith('query', expect.objectContaining({ offset: 0 }));
  });

  it('should show truncation warning when results equal the limit', async () => {
    const cmd = createSearchCommand();
    const oneResult = [
      {
        id: 'result-0',
        type: 'note' as const,
        title: 'Result 0',
        snippet: 'snippet',
        folderId: null,
        modified: Date.now(),
        sdId: 'sd-1',
      },
    ];
    mockClient.search.mockResolvedValue(oneResult);

    // Use --limit 1 so 1 result == limit, triggering the warning
    await cmd.parseAsync(['node', 'test', 'query', '--limit', '1']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toMatch(/limit reached|--offset/i);
  });

  it('should not show truncation warning when results are fewer than the limit', async () => {
    const cmd = createSearchCommand();
    const oneResult = [
      {
        id: 'result-0',
        type: 'note' as const,
        title: 'Result 0',
        snippet: 'snippet',
        folderId: null,
        modified: Date.now(),
        sdId: 'sd-1',
      },
    ];
    mockClient.search.mockResolvedValue(oneResult);

    // Use --limit 2 so 1 result < limit, no warning
    await cmd.parseAsync(['node', 'test', 'query', '--limit', '2']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).not.toMatch(/limit reached/i);
  });

  // ─── Full ID display ───────────────────────────────────────────────────────

  it('shows full note ID (not truncated to 8 chars) in text output', async () => {
    const cmd = createSearchCommand();
    const fullNoteId = 'abcdef0123456789abcdef01';
    mockClient.search.mockResolvedValue([
      {
        id: fullNoteId,
        type: 'note' as const,
        title: 'My Note',
        snippet: 'snippet',
        folderId: null,
        modified: Date.now(),
        sdId: 'sd-1',
      },
    ]);

    await cmd.parseAsync(['node', 'test', 'query']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain(fullNoteId);
  });

  it('shows full task slug (not truncated raw ID) in text output', async () => {
    const cmd = createSearchCommand();
    const taskId = 'abcdef0123456789abcdef01';
    const taskSlug = {
      full: 'TEST-abc:def0123456789abcdef01',
      short: 'TEST-abc',
      uniquePrefix: 'abc',
      rest: 'def0123456789abcdef01',
    };
    mockClient.search.mockResolvedValue([
      {
        id: taskId,
        type: 'task' as const,
        title: 'My Task',
        snippet: 'snippet',
        folderId: null,
        modified: Date.now(),
        sdId: 'sd-1',
        slug: taskSlug,
      },
    ]);

    await cmd.parseAsync(['node', 'test', 'query']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain(taskSlug.full);
  });
});
