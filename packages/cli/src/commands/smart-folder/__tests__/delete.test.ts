import { createDeleteCommand } from '../delete';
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

describe('smart-folder delete command', () => {
  let deleteCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    deleteCommand = createDeleteCommand();
    mockClient = { deleteSmartFolder: jest.fn() };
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

  it('deletes with --force flag without prompting', async () => {
    mockClient.deleteSmartFolder.mockResolvedValue({ success: true });

    await deleteCommand.parseAsync(['node', 'test', 'sf-1', '--force']);

    expect(mockClient.deleteSmartFolder).toHaveBeenCalledWith('sf-1');
    expect(consoleLogSpy).toHaveBeenCalled();
  });

  it('handles API errors gracefully', async () => {
    mockClient.deleteSmartFolder.mockRejectedValue(new Error('Not found'));

    await expect(deleteCommand.parseAsync(['node', 'test', 'sf-1', '--force'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
