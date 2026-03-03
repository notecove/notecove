import { createCreateCommand } from '../create';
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
  title: 'Test Task',
  slug: { full: 'TEST-abc:123', short: 'TEST-abc' },
  stateName: 'Todo',
  priority: null,
  typeName: null,
  color: null,
  parentTaskId: null,
};

describe('task create command', () => {
  let createCommand: Command;
  let mockClient: {
    createTask: jest.Mock;
    addBlockingTask: jest.Mock;
    addDiscoveredFrom: jest.Mock;
  };
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    createCommand = createCreateCommand();

    mockClient = {
      createTask: jest.fn().mockResolvedValue(mockTask),
      addBlockingTask: jest.fn().mockResolvedValue({}),
      addDiscoveredFrom: jest.fn().mockResolvedValue({}),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: mockConfig,
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.getProjectSlug as jest.Mock).mockReturnValue('TEST');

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

  it('should create a task with human-readable output by default', async () => {
    await createCommand.parseAsync(['node', 'test', 'Test Task']);

    expect(mockClient.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Test Task',
        projectSlugPrefix: 'TEST',
      })
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Task created'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Test Task'));
  });

  it('should output JSON when --json flag is used', async () => {
    await createCommand.parseAsync(['node', 'test', 'Test Task', '--json']);

    expect(mockClient.createTask).toHaveBeenCalled();
    const jsonOutput = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(jsonOutput) as Record<string, unknown>;
    expect(parsed.id).toBe('task-id-abc123');
    expect((parsed.slug as Record<string, unknown>).full).toBe('TEST-abc:123');
    expect(parsed.title).toBe('Test Task');
  });

  it('should not output human-readable text when --json is used', async () => {
    await createCommand.parseAsync(['node', 'test', 'Test Task', '--json']);

    // Should only have one console.log call (the JSON output)
    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    // The single call should be valid JSON
    expect(() => {
      JSON.parse(consoleLogSpy.mock.calls[0][0] as string);
    }).not.toThrow();
  });

  it('should handle API errors gracefully', async () => {
    mockClient.createTask.mockRejectedValue(new Error('Server error'));

    await expect(createCommand.parseAsync(['node', 'test', 'Failing Task'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
