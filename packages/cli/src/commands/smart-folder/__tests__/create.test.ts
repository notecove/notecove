import { createCreateCommand } from '../create';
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

describe('smart-folder create command', () => {
  let createCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    createCommand = createCreateCommand();
    mockClient = { createSmartFolder: jest.fn() };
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

  it('creates smart folder with required args and --json', async () => {
    const created = { id: 'sf-new', name: 'My Folder', sdId: 'sd-1', icon: 'folder' };
    mockClient.createSmartFolder.mockResolvedValue({ smartFolder: created });

    await createCommand.parseAsync(['node', 'test', 'My Folder', '--sd', 'sd-1', '--json']);

    expect(mockClient.createSmartFolder).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'My Folder',
        sdId: 'sd-1',
      })
    );
    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output) as { id: string };
    expect(parsed.id).toBe('sf-new');
  });

  it('passes --icon flag to API', async () => {
    mockClient.createSmartFolder.mockResolvedValue({ smartFolder: { id: 'sf-1' } });

    await createCommand.parseAsync([
      'node',
      'test',
      'My Folder',
      '--sd',
      'sd-1',
      '--icon',
      'star',
      '--json',
    ]);

    expect(mockClient.createSmartFolder).toHaveBeenCalledWith(
      expect.objectContaining({ icon: 'star' })
    );
  });

  it('passes --tags flag as includeTagNames in filter', async () => {
    mockClient.createSmartFolder.mockResolvedValue({ smartFolder: { id: 'sf-1' } });

    await createCommand.parseAsync([
      'node',
      'test',
      'Tagged',
      '--sd',
      'sd-1',
      '--tags',
      'foo,bar',
      '--json',
    ]);

    const call = mockClient.createSmartFolder.mock.calls[0][0] as {
      filter: { tagFilter: { includeTagNames: string[] } };
    };
    expect(call.filter.tagFilter?.includeTagNames).toEqual(['foo', 'bar']);
  });

  it('accepts --item-types flag', async () => {
    mockClient.createSmartFolder.mockResolvedValue({ smartFolder: { id: 'sf-1' } });

    await createCommand.parseAsync([
      'node',
      'test',
      'Notes Only',
      '--sd',
      'sd-1',
      '--item-types',
      'note',
      '--json',
    ]);

    const call = mockClient.createSmartFolder.mock.calls[0][0] as {
      filter: { itemTypes: string[] };
    };
    expect(call.filter.itemTypes).toEqual(['note']);
  });

  it('accepts --filter-json for full filter override', async () => {
    mockClient.createSmartFolder.mockResolvedValue({ smartFolder: { id: 'sf-1' } });
    const fullFilter = {
      version: 1,
      itemTypes: ['task'],
      folderIds: null,
      includeSubfolders: false,
      tagFilter: null,
      textSearch: 'hello',
      createdAfter: null,
      createdBefore: null,
      modifiedAfter: null,
      modifiedBefore: null,
      combineMode: 'and',
    };

    await createCommand.parseAsync([
      'node',
      'test',
      'Tasks',
      '--sd',
      'sd-1',
      '--filter-json',
      JSON.stringify(fullFilter),
      '--json',
    ]);

    const call = mockClient.createSmartFolder.mock.calls[0][0] as { filter: typeof fullFilter };
    expect(call.filter.textSearch).toBe('hello');
    expect(call.filter.itemTypes).toEqual(['task']);
  });

  it('exits with error when --sd is missing', async () => {
    await expect(createCommand.parseAsync(['node', 'test', 'My Folder'])).rejects.toThrow(
      'process.exit called'
    );

    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('handles API errors gracefully', async () => {
    mockClient.createSmartFolder.mockRejectedValue(new Error('Bad input'));

    await expect(
      createCommand.parseAsync(['node', 'test', 'My Folder', '--sd', 'sd-1'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
