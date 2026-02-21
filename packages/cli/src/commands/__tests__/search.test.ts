import { searchCommand } from '../search.js';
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
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('[Task]'));
  });

  it('should output JSON when --json flag is used', async () => {
    const mockResults = [
      {
        id: 'note-1',
        type: 'note' as const,
        title: 'Test Note',
        snippet: 'Snippet',
        folderId: null,
        modified: Date.now(),
        sdId: 'sd-1',
      },
    ];

    mockClient.search.mockResolvedValue(mockResults);

    await searchCommand.parseAsync(['node', 'test', 'test', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "note-1"'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"type": "note"'));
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
    });
  });
});
