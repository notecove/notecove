import { createChangeCommand } from '../change';
import * as utils from '../../../utils/index';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn(),
  resolveSlugOrExit: jest.fn(),
  resolveSlugsOrExit: jest.fn(),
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

const mockTask = {
  id: 'task-id-abc123',
  title: 'Updated Task',
  slug: { full: 'TEST-abc:123', short: 'TEST-abc' },
  stateName: 'Done',
  priority: 2,
  typeName: null,
  color: null,
  parentTaskId: null,
};

describe('task change command', () => {
  let changeCommand: Command;
  let mockClient: {
    updateTask: jest.Mock;
    updateTaskContent: jest.Mock;
    getTask: jest.Mock;
    addBlockingTask: jest.Mock;
    removeBlockingTask: jest.Mock;
    addDiscoveredFrom: jest.Mock;
  };
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    changeCommand = createChangeCommand();

    mockClient = {
      updateTask: jest.fn().mockResolvedValue(undefined),
      updateTaskContent: jest.fn().mockResolvedValue(undefined),
      getTask: jest.fn().mockResolvedValue(mockTask),
      addBlockingTask: jest.fn().mockResolvedValue({}),
      removeBlockingTask: jest.fn().mockResolvedValue({}),
      addDiscoveredFrom: jest.fn().mockResolvedValue({}),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: mockConfig,
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.getProjectSlug as jest.Mock).mockReturnValue('TEST');
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue('task-id-abc123');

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

  it('should update a task with human-readable output by default', async () => {
    await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--title', 'Updated Task']);

    expect(mockClient.updateTask).toHaveBeenCalled();
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Task updated'));
  });

  it('should output JSON when --json flag is used', async () => {
    await changeCommand.parseAsync([
      'node',
      'test',
      'TEST-abc',
      '--title',
      'Updated Task',
      '--json',
    ]);

    expect(mockClient.updateTask).toHaveBeenCalled();
    const jsonOutput = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(jsonOutput) as Record<string, unknown>;
    expect(parsed.id).toBe('task-id-abc123');
    expect((parsed.slug as Record<string, unknown>).full).toBe('TEST-abc:123');
    expect(parsed.title).toBe('Updated Task');
  });

  it('should not output human-readable text when --json is used', async () => {
    await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--state', 'Done', '--json']);

    // Should only have one console.log call (the JSON output)
    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(() => {
      JSON.parse(consoleLogSpy.mock.calls[0][0] as string);
    }).not.toThrow();
  });

  it('should error when no options are provided', async () => {
    await expect(changeCommand.parseAsync(['node', 'test', 'TEST-abc'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('At least one option must be provided')
    );
  });

  it('should handle API errors gracefully', async () => {
    (utils.resolveSlugOrExit as jest.Mock).mockRejectedValue(new Error('Task not found'));

    await expect(
      changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--title', 'Fail'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Task not found');
  });
});
