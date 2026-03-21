import { createRestoreCommand } from '../restore';
import * as utils from '../../../utils/index';
import type { Command } from 'commander';
import { createMockAPIClient } from '../../../__tests__/test-utils';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

const mockProject = {
  id: 'proj-1',
  name: 'Test Project',
  slugPrefix: 'TEST',
  sdId: 'sd-1',
  defaultFolderId: null,
  deleted: false,
  purged: false,
  stateCount: 2,
  typeCount: 1,
  taskCount: 10,
  activeTaskCount: 3,
  states: [],
  types: [],
  created: 1000000,
  modified: 2000000,
};

describe('project restore command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let restoreCommand: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    restoreCommand = createRestoreCommand();

    mockClient = createMockAPIClient({
      restoreProject: jest.fn().mockResolvedValue(mockProject),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: {
        version: 2,
        profileId: 'test',
        scope: {
          projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
          storage: { mode: 'none' },
        },
        sharedSecret: 'secret',
      },
      path: '/path/to/.notecove',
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

  it('restores the project and prints updated details', async () => {
    await restoreCommand.parseAsync(['TEST'], { from: 'user' });

    expect(mockClient.restoreProject).toHaveBeenCalledWith('TEST');
    const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
    expect(output).toContain('Test Project');
    expect(output).toContain('restored');
  });

  it('prints error and exits if restoreProject fails', async () => {
    mockClient.restoreProject.mockRejectedValue(new Error('Cannot restore a purged project'));

    await expect(restoreCommand.parseAsync(['TEST'], { from: 'user' })).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('purged')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('prints error and exits if project not found', async () => {
    mockClient.restoreProject.mockRejectedValue(new Error('Request failed: 404'));

    await expect(restoreCommand.parseAsync(['TEST'], { from: 'user' })).rejects.toThrow(
      'process.exit called'
    );

    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
