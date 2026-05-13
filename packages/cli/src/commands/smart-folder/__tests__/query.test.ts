import { createQueryCommand } from '../query';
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

describe('smart-folder query command', () => {
  let queryCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    queryCommand = createQueryCommand();
    mockClient = { querySmartFolder: jest.fn() };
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

  it('runs query and outputs JSON results', async () => {
    const results = [
      { id: 'note-1', title: 'Hello' },
      { id: 'note-2', title: 'World' },
    ];
    mockClient.querySmartFolder.mockResolvedValue({ results });

    await queryCommand.parseAsync(['node', 'test', 'sf-1', '--json']);

    expect(mockClient.querySmartFolder).toHaveBeenCalledWith('sf-1', undefined);
    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(2);
  });

  it('passes --limit to querySmartFolder', async () => {
    mockClient.querySmartFolder.mockResolvedValue({ results: [] });

    await queryCommand.parseAsync(['node', 'test', 'sf-1', '--limit', '25', '--json']);

    expect(mockClient.querySmartFolder).toHaveBeenCalledWith('sf-1', 25);
  });

  it('handles API errors gracefully', async () => {
    mockClient.querySmartFolder.mockRejectedValue(new Error('Query failed'));

    await expect(queryCommand.parseAsync(['node', 'test', 'sf-1'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
