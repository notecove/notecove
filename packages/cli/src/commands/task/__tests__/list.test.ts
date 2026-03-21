import { listCommand } from '../list';
import * as utils from '../../../utils/index';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn(),
  resolveSlugOrExit: jest.fn(),
  coloredDot: jest.fn().mockReturnValue('●'),
  priorityBars: jest.fn().mockReturnValue('▮▮▮'),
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

describe('task list command', () => {
  let mockClient: { listTasks: jest.Mock };
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = {
      listTasks: jest.fn().mockResolvedValue([]),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: mockConfig,
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.getProjectSlug as jest.Mock).mockReturnValue('TEST');

    // Reset commander option state between tests (singleton command)
    listCommand.setOptionValue('json', undefined);
    listCommand.setOptionValue('parent', undefined);
    listCommand.setOptionValue('assignee', []);
    listCommand.setOptionValue('unassigned', undefined);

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

  it('should list tasks with default options', async () => {
    const mockTasks = [
      {
        id: 'task-1',
        title: 'Test Task',
        slug: { full: 'TEST-abc:123', short: 'TEST-abc' },
        stateColor: '#22C55E',
        priority: 3,
        blockerCount: 0,
      },
    ];
    mockClient.listTasks.mockResolvedValue(mockTasks);

    await listCommand.parseAsync(['node', 'test']);

    expect(mockClient.listTasks).toHaveBeenCalledWith(
      expect.objectContaining({ projectSlugPrefix: 'TEST' })
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Test Task'));
  });

  it('should handle API error when project is not found', async () => {
    mockClient.listTasks.mockRejectedValue(
      new Error('Request failed: 404 {"error":"Project not found: CLAU"}')
    );

    await expect(listCommand.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('Project not found')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should output JSON when --json flag is used', async () => {
    const mockTasks = [
      {
        id: 'task-1',
        title: 'JSON Task',
        slug: { full: 'TEST-abc:123', short: 'TEST-abc' },
      },
    ];
    mockClient.listTasks.mockResolvedValue(mockTasks);

    await listCommand.parseAsync(['node', 'test', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "task-1"'));
  });

  it('should show empty message when no tasks found', async () => {
    mockClient.listTasks.mockResolvedValue([]);

    await listCommand.parseAsync(['node', 'test']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('No tasks found'));
  });

  it('should pass --parent as parentTaskId to listTasks after resolving slug', async () => {
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue('resolved-parent-id');
    mockClient.listTasks.mockResolvedValue([]);

    await listCommand.parseAsync(['node', 'test', '--parent', 'TEST-abc']);

    expect(utils.resolveSlugOrExit).toHaveBeenCalledWith(mockClient, 'TEST-abc', 'TEST');
    expect(mockClient.listTasks).toHaveBeenCalledWith(
      expect.objectContaining({ parentTaskId: 'resolved-parent-id' })
    );
  });

  it('should pass --assignee to listTasks', async () => {
    mockClient.listTasks.mockResolvedValue([]);
    listCommand.setOptionValue('assignee', []);

    await listCommand.parseAsync(['node', 'test', '--assignee', '@drew']);

    expect(mockClient.listTasks).toHaveBeenCalledWith(
      expect.objectContaining({ assigneeIds: ['@drew'] })
    );
  });

  it('should pass multiple --assignee values to listTasks', async () => {
    mockClient.listTasks.mockResolvedValue([]);
    listCommand.setOptionValue('assignee', []);

    await listCommand.parseAsync(['node', 'test', '--assignee', '@drew', '--assignee', 'claude']);

    expect(mockClient.listTasks).toHaveBeenCalledWith(
      expect.objectContaining({ assigneeIds: ['@drew', 'claude'] })
    );
  });

  it('should pass --unassigned as empty assigneeIds to listTasks', async () => {
    mockClient.listTasks.mockResolvedValue([]);
    listCommand.setOptionValue('assignee', []);
    listCommand.setOptionValue('unassigned', undefined);

    await listCommand.parseAsync(['node', 'test', '--unassigned']);

    expect(mockClient.listTasks).toHaveBeenCalledWith(
      expect.objectContaining({ unassigned: true })
    );
  });
});
