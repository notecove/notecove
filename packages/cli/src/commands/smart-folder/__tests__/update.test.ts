import { createUpdateCommand } from '../update';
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

describe('smart-folder update command', () => {
  let updateCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    updateCommand = createUpdateCommand();
    mockClient = { updateSmartFolder: jest.fn() };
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

  it('updates name with --name flag', async () => {
    mockClient.updateSmartFolder.mockResolvedValue({ success: true });

    await updateCommand.parseAsync(['node', 'test', 'sf-1', '--name', 'New Name']);

    expect(mockClient.updateSmartFolder).toHaveBeenCalledWith(
      'sf-1',
      expect.objectContaining({ name: 'New Name' })
    );
  });

  it('updates icon with --icon flag', async () => {
    mockClient.updateSmartFolder.mockResolvedValue({ success: true });

    await updateCommand.parseAsync(['node', 'test', 'sf-1', '--icon', 'star']);

    expect(mockClient.updateSmartFolder).toHaveBeenCalledWith(
      'sf-1',
      expect.objectContaining({ icon: 'star' })
    );
  });

  it('updates tags via --tags flag', async () => {
    mockClient.updateSmartFolder.mockResolvedValue({ success: true });

    await updateCommand.parseAsync(['node', 'test', 'sf-1', '--tags', 'alpha,beta']);

    const call = mockClient.updateSmartFolder.mock.calls[0] as [
      string,
      { filter: { tagFilter: { includeTagNames: string[] } } },
    ];
    expect(call[1].filter?.tagFilter?.includeTagNames).toEqual(['alpha', 'beta']);
  });

  it('accepts --filter-json for full filter override', async () => {
    mockClient.updateSmartFolder.mockResolvedValue({ success: true });
    const fullFilter = { version: 1, itemTypes: ['note'], textSearch: 'hello' };

    await updateCommand.parseAsync([
      'node',
      'test',
      'sf-1',
      '--filter-json',
      JSON.stringify(fullFilter),
    ]);

    const call = mockClient.updateSmartFolder.mock.calls[0] as [
      string,
      { filter: typeof fullFilter },
    ];
    expect(call[1].filter?.textSearch).toBe('hello');
  });

  it('exits with error when no update fields provided', async () => {
    await expect(updateCommand.parseAsync(['node', 'test', 'sf-1'])).rejects.toThrow(
      'process.exit called'
    );

    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('handles API errors gracefully', async () => {
    mockClient.updateSmartFolder.mockRejectedValue(new Error('Not found'));

    await expect(updateCommand.parseAsync(['node', 'test', 'sf-1', '--name', 'X'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
