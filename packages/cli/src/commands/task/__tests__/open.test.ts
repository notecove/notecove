import { createOpenCommand } from '../open';
import * as utils from '../../../utils/index';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn(),
  resolveSlugOrExit: jest.fn(),
}));

const mockConfig = {
  version: 2,
  profileId: 'test',
  scope: {
    projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
    storage: { mode: 'none' },
  },
  sharedSecret: 'secret',
  projectSlugPrefix: 'TEST',
};

describe('task open command', () => {
  let mockClient: { openTask: jest.Mock };
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = {
      openTask: jest.fn().mockResolvedValue({ success: true }),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: mockConfig,
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.getProjectSlug as jest.Mock).mockReturnValue('TEST');
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue('task-internal-id-abc');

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

  it('resolves slug and opens task in desktop app', async () => {
    const cmd = createOpenCommand();
    await cmd.parseAsync(['node', 'test', 'TEST-abc']);

    expect(utils.resolveSlugOrExit).toHaveBeenCalledWith(mockClient, 'TEST-abc', 'TEST');
    expect(mockClient.openTask).toHaveBeenCalledWith('task-internal-id-abc');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Opened task'));
  });

  it('shows error when task not found', async () => {
    (utils.resolveSlugOrExit as jest.Mock).mockRejectedValue(new Error('Task not found'));
    const cmd = createOpenCommand();

    await expect(cmd.parseAsync(['node', 'test', 'TEST-notexist'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to open task'),
      'Task not found'
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('shows error when desktop app is not running', async () => {
    mockClient.openTask.mockRejectedValue(new Error('Desktop app not running'));
    const cmd = createOpenCommand();

    await expect(cmd.parseAsync(['node', 'test', 'TEST-abc'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Desktop app not running');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
