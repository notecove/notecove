import { createShowCommand } from '../show';
import * as utils from '../../../utils/index';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

const mockConfig = {
  config: {
    version: 2,
    profileId: 'test',
    scope: { projects: { mode: 'allowlist', allowedSlugs: [] }, storage: { mode: 'none' } },
    sharedSecret: 'secret',
    projectSlugPrefix: 'TEST',
  },
  path: '/path/to/.notecove',
};

describe('smart-folder show command', () => {
  let showCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    showCommand = createShowCommand();
    mockClient = { getSmartFolder: jest.fn() };
    (utils.getConfigOrFail as jest.Mock).mockReturnValue(mockConfig);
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

  const baseFilter = {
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
  const baseSort = { field: 'modified', direction: 'desc' };

  it('outputs smart folder as JSON with --json', async () => {
    const sf = {
      id: 'sf-1',
      name: 'Test',
      sdId: 'sd-1',
      icon: 'star',
      filter: baseFilter,
      sort: baseSort,
      created: 1000,
      modified: 2000,
      deleted: false,
      order: 0,
    };
    mockClient.getSmartFolder.mockResolvedValue({ smartFolder: sf });

    await showCommand.parseAsync(['node', 'test', 'sf-1', '--json']);

    expect(mockClient.getSmartFolder).toHaveBeenCalledWith('sf-1');
    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output) as { id: string };
    expect(parsed.id).toBe('sf-1');
  });

  it('displays smart folder details in human format', async () => {
    const sf = {
      id: 'sf-1',
      name: 'My Folder',
      sdId: 'sd-1',
      icon: 'star',
      filter: { ...baseFilter, itemTypes: ['note'] },
      sort: baseSort,
      created: 1000,
      modified: 2000,
      deleted: false,
      order: 0,
    };
    mockClient.getSmartFolder.mockResolvedValue({ smartFolder: sf });

    await showCommand.parseAsync(['node', 'test', 'sf-1']);

    const calls = consoleLogSpy.mock.calls.map((c) => String(c[0]));
    expect(calls.join('\n')).toContain('My Folder');
  });

  it('exits with error on API failure', async () => {
    mockClient.getSmartFolder.mockRejectedValue(new Error('Not found'));

    await expect(showCommand.parseAsync(['node', 'test', 'sf-missing', '--json'])).rejects.toThrow(
      'process.exit called'
    );

    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema for a single smart folder', async () => {
      await showCommand.parseAsync(['node', 'test', 'sf-1', '--json-schema']);

      expect(mockClient.getSmartFolder).not.toHaveBeenCalled();
      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(printed.properties).toHaveProperty('filter');
      expect(printed.properties).toHaveProperty('sort');
      expect(printed.properties).not.toHaveProperty('filterJson');
      expect(printed.properties).not.toHaveProperty('sortJson');
    });
  });
});
