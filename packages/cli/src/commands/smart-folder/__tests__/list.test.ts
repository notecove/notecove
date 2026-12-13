import { createListCommand } from '../list';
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

const makeFolder = (id: string, sdId: string, name: string) => ({
  id,
  sdId,
  name,
  icon: 'star',
  filter: {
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
  },
  sort: { field: 'modified', direction: 'desc' },
  created: 1000,
  modified: 2000,
  deleted: false,
  order: 0,
});

describe('smart-folder list command', () => {
  let listCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    listCommand = createListCommand();
    mockClient = { listSmartFolders: jest.fn() };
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

  it('outputs JSON array with --json', async () => {
    const folders = [makeFolder('sf-1', 'sd-1', 'Alpha'), makeFolder('sf-2', 'sd-2', 'Beta')];
    mockClient.listSmartFolders.mockResolvedValue({ smartFolders: folders });

    await listCommand.parseAsync(['node', 'test', '--json']);

    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(2);
  });

  it('passes --sd to listSmartFolders', async () => {
    mockClient.listSmartFolders.mockResolvedValue({ smartFolders: [] });

    await listCommand.parseAsync(['node', 'test', '--sd', 'sd-42', '--json']);

    expect(mockClient.listSmartFolders).toHaveBeenCalledWith('sd-42');
  });

  it('calls listSmartFolders with no arg when --sd not provided', async () => {
    mockClient.listSmartFolders.mockResolvedValue({ smartFolders: [] });

    await listCommand.parseAsync(['node', 'test', '--json']);

    expect(mockClient.listSmartFolders).toHaveBeenCalledWith(undefined);
  });

  it('handles API errors gracefully', async () => {
    mockClient.listSmartFolders.mockRejectedValue(new Error('Connection failed'));

    await expect(listCommand.parseAsync(['node', 'test', '--json'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema for a flat array of smart folders', async () => {
      await listCommand.parseAsync(['node', 'test', '--json-schema']);

      expect(mockClient.listSmartFolders).not.toHaveBeenCalled();
      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      const itemSchema = printed.items;
      expect(itemSchema.additionalProperties).toBe(false);
      expect(itemSchema.properties).toHaveProperty('filter');
      expect(itemSchema.properties).toHaveProperty('sort');
      expect(itemSchema.properties).not.toHaveProperty('filterJson');
      expect(itemSchema.properties).not.toHaveProperty('sortJson');
    });
  });
});
