import { showCommand } from '../show';
import * as utils from '../../../utils/index';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn().mockReturnValue(undefined),
  resolveSlugOrExit: jest.fn().mockResolvedValue('task-id-123'),
}));

describe('task show command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  const baseTask = {
    id: 'task-id-123',
    title: 'Test Task',
    slug: { full: 'TEST-1', short: '1', uniquePrefix: 'TEST', rest: '1' },
    sdId: 'sd-1',
    folderId: 'folder-1',
    projectId: 'project-1',
    projectName: 'Test Project',
    stateId: 'state-todo',
    stateName: 'Todo',
    priority: null,
    typeName: null,
    assigneeId: null,
    parentTaskId: null,
    childCount: 0,
    blockerCount: 0,
    discoveredFromCount: 0,
    created: 1000000,
    modified: 2000000,
    deleted: false,
    pinned: false,
    contentPreview: '',
  };

  beforeEach(() => {
    mockClient = {
      getTask: jest.fn().mockResolvedValue(baseTask),
      getTaskHistoryTags: jest.fn().mockResolvedValue([]),
      getTaskComments: jest.fn().mockResolvedValue([]),
      getChildTasks: jest.fn().mockResolvedValue([]),
      getBlockingTasks: jest.fn().mockResolvedValue([]),
      getDiscoveredFromTasks: jest.fn().mockResolvedValue([]),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: {
        version: 2,
        profileId: 'test',
        scope: {
          projects: { mode: 'all', allowedSlugs: [] },
          storage: { mode: 'all' },
        },
        sharedSecret: 'secret',
      },
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue('task-id-123');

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
    // Reset Commander option state
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (showCommand as any)._optionValues = {};
  });

  it('should show task with markdown content by default', async () => {
    mockClient.getTask.mockResolvedValue({ ...baseTask, description: 'Task description' });

    await showCommand.parseAsync(['node', 'test', 'TEST-1']);

    expect(mockClient.getTask).toHaveBeenCalledWith('task-id-123', 'markdown', undefined, true);
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Test Task'));
  });

  it('should honor an explicit --format when combined with --json and NOT strip description', async () => {
    mockClient.getTask.mockResolvedValue({
      ...baseTask,
      description: 'Task description',
      contentText: 'Task description plain text',
    });

    await showCommand.parseAsync(['node', 'test', 'TEST-1', '--format', 'markdown', '--json']);

    expect(mockClient.getTask).toHaveBeenCalledWith('task-id-123', 'markdown', undefined, true);
    const output = JSON.parse(
      consoleLogSpy.mock.calls[consoleLogSpy.mock.calls.length - 1][0] as string
    );
    expect(output.description).toBe('Task description');
    expect(output.contentText).toBe('Task description plain text');
  });

  it('should strip description when --format json is explicitly combined with --json', async () => {
    mockClient.getTask.mockResolvedValue({
      ...baseTask,
      description: 'Task description',
      contentJson: { type: 'doc' },
      contentText: 'Task description plain text',
    });

    await showCommand.parseAsync(['node', 'test', 'TEST-1', '--format', 'json', '--json']);

    const output = JSON.parse(
      consoleLogSpy.mock.calls[consoleLogSpy.mock.calls.length - 1][0] as string
    );
    expect(output.description).toBeUndefined();
    expect(output.contentJson).toEqual({ type: 'doc' });
    expect(output.contentText).toBe('Task description plain text');
  });

  it('should default to format=json when bare --json is used (no --format)', async () => {
    mockClient.getTask.mockResolvedValue({
      ...baseTask,
      description: 'Task description',
      contentJson: { type: 'doc' },
      contentText: 'Task description plain text',
    });

    await showCommand.parseAsync(['node', 'test', 'TEST-1', '--json']);

    expect(mockClient.getTask).toHaveBeenCalledWith('task-id-123', 'json', undefined, true);
    const output = JSON.parse(
      consoleLogSpy.mock.calls[consoleLogSpy.mock.calls.length - 1][0] as string
    );
    expect(output.description).toBeUndefined();
    expect(output.contentText).toBe('Task description plain text');
  });

  it('should call getTask with markdown-with-comments format', async () => {
    mockClient.getTask.mockResolvedValue({
      ...baseTask,
      description:
        'Task body.\n\n---\n## Comments\n\n**Thread abc** (line 1, chars 1-4: "Task")\n- Drew: Looks good\n',
    });

    await showCommand.parseAsync(['node', 'test', 'TEST-1', '--format', 'markdown-with-comments']);

    expect(mockClient.getTask).toHaveBeenCalledWith(
      'task-id-123',
      'markdown-with-comments',
      undefined,
      true
    );
  });

  it('should display comment block from markdown-with-comments response', async () => {
    mockClient.getTask.mockResolvedValue({
      ...baseTask,
      description:
        'Task body.\n\n---\n## Comments\n\n**Thread abc** (line 1, chars 1-4: "Task")\n- Drew: Needs revision\n',
    });

    await showCommand.parseAsync(['node', 'test', 'TEST-1', '--format', 'markdown-with-comments']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('## Comments'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Drew: Needs revision'));
  });

  // ---------------------------------------------------------------------------
  // Historical view: --timestamp and --tag
  // ---------------------------------------------------------------------------

  describe('--timestamp', () => {
    it('should pass timestamp to getTask and show historical header', async () => {
      mockClient.getTask.mockResolvedValue({
        ...baseTask,
        description: 'Old description',
        historicalAt: 1500000,
      });

      await showCommand.parseAsync(['node', 'test', 'TEST-1', '--timestamp', '1500000']);

      expect(mockClient.getTask).toHaveBeenCalledWith('task-id-123', 'markdown', '1500000', true);
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('historical'));
    });
  });

  describe('--tag', () => {
    it('should resolve tag by name and pass historyTimestamp to getTask', async () => {
      mockClient.getTaskHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v1.0', createdAt: 1000000, historyTimestamp: 900000 },
      ]);
      mockClient.getTask.mockResolvedValue({
        ...baseTask,
        description: 'Content at v1.0',
        historicalAt: 900000,
      });

      await showCommand.parseAsync(['node', 'test', 'TEST-1', '--tag', 'v1.0']);

      expect(mockClient.getTaskHistoryTags).toHaveBeenCalledWith('task-id-123');
      expect(mockClient.getTask).toHaveBeenCalledWith('task-id-123', 'markdown', 900000, true);
    });

    it('should use createdAt when tag has no historyTimestamp', async () => {
      mockClient.getTaskHistoryTags.mockResolvedValue([
        { id: 'tag-2', name: 'current', createdAt: 2000000 },
      ]);
      mockClient.getTask.mockResolvedValue({ ...baseTask, historicalAt: 2000000 });

      await showCommand.parseAsync(['node', 'test', 'TEST-1', '--tag', 'current']);

      expect(mockClient.getTask).toHaveBeenCalledWith('task-id-123', 'markdown', 2000000, true);
    });

    it('should error when tag name is not found', async () => {
      mockClient.getTaskHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v2.0', createdAt: 1000 },
      ]);

      await expect(
        showCommand.parseAsync(['node', 'test', 'TEST-1', '--tag', 'v1.0'])
      ).rejects.toThrow();

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('No tag'));
    });

    it('should error when tag name is ambiguous', async () => {
      mockClient.getTaskHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v1.0', createdAt: 1000 },
        { id: 'tag-2', name: 'v1.0', createdAt: 2000 },
      ]);

      await expect(
        showCommand.parseAsync(['node', 'test', 'TEST-1', '--tag', 'v1.0'])
      ).rejects.toThrow();

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('ambiguous'));
    });
  });
});
