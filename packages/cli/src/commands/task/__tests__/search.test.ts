import { searchCommand } from '../search';
import * as utils from '../../../utils/index';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn(),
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

describe('task search command', () => {
  let mockClient: { searchTasks: jest.Mock };
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = {
      searchTasks: jest.fn().mockResolvedValue([]),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: mockConfig,
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.getProjectSlug as jest.Mock).mockReturnValue('TEST');

    searchCommand.setOptionValue('json', undefined);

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

  it('should search tasks with the given query', async () => {
    mockClient.searchTasks.mockResolvedValue([]);

    await searchCommand.parseAsync(['node', 'test', 'my query']);

    expect(mockClient.searchTasks).toHaveBeenCalledWith(
      'my query',
      expect.objectContaining({ projectSlugPrefix: 'TEST' })
    );
  });

  it('should pass --state through to searchTasks', async () => {
    await searchCommand.parseAsync(['node', 'test', 'my query', '--state', 'Doing']);

    expect(mockClient.searchTasks).toHaveBeenCalledWith(
      'my query',
      expect.objectContaining({ state: 'Doing' })
    );
  });

  it('should surface an error requiring --project when the server rejects --state without a project', async () => {
    mockClient.searchTasks.mockRejectedValue(
      new Error('Request failed: 400 {"error":"--state requires --project to be specified"}')
    );

    await expect(
      searchCommand.parseAsync(['node', 'test', 'my query', '--state', 'Doing'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('--state requires --project')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should surface a rich "State not found" error from the server, including valid state names', async () => {
    mockClient.searchTasks.mockRejectedValue(
      new Error('State not found: "Bogus" for project proj-1. Valid states: To Do, Doing, Done')
    );

    await expect(
      searchCommand.parseAsync(['node', 'test', 'my query', '--state', 'Bogus'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('Valid states: To Do, Doing, Done')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
