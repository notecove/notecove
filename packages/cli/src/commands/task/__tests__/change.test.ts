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
  parentTaskId: null,
};

const mockMovedTask = {
  id: 'task-id-abc123',
  title: 'Moved Task',
  slug: { full: 'DEST-abc:123', short: 'DEST-abc' },
  stateName: 'To Do',
  priority: 3,
  typeName: null,
  parentTaskId: null,
  projectSlugPrefix: 'DEST',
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
    moveTaskToProject: jest.Mock;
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
      moveTaskToProject: jest.fn().mockResolvedValue(mockMovedTask),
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

  describe('--move-to-project', () => {
    it('should call moveTaskToProject with the target project slug', async () => {
      await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--move-to-project', 'DEST']);

      expect(mockClient.moveTaskToProject).toHaveBeenCalledWith('task-id-abc123', 'DEST', {
        moveToDefaultFolder: false,
      });
    });

    it('should pass moveToDefaultFolder=true when --move-to-default-folder is set', async () => {
      await changeCommand.parseAsync([
        'node',
        'test',
        'TEST-abc',
        '--move-to-project',
        'DEST',
        '--move-to-default-folder',
      ]);

      expect(mockClient.moveTaskToProject).toHaveBeenCalledWith('task-id-abc123', 'DEST', {
        moveToDefaultFolder: true,
      });
    });

    it('should output old slug → new slug on success', async () => {
      await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--move-to-project', 'DEST']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      expect(output).toContain('TEST-abc');
      expect(output).toContain('DEST-abc');
    });

    it('should output JSON with new slug when --json is used', async () => {
      await changeCommand.parseAsync([
        'node',
        'test',
        'TEST-abc',
        '--move-to-project',
        'DEST',
        '--json',
      ]);

      expect(mockClient.moveTaskToProject).toHaveBeenCalled();
      const jsonOutput = consoleLogSpy.mock.calls[0][0] as string;
      const parsed = JSON.parse(jsonOutput) as Record<string, unknown>;
      expect((parsed.slug as Record<string, unknown>).full).toBe('DEST-abc:123');
    });

    it('should be accepted as a valid option without other flags (not trigger "no options" error)', async () => {
      await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--move-to-project', 'DEST']);

      expect(consoleErrorSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('At least one option must be provided')
      );
    });

    it('should not call updateTask when --move-to-project is used', async () => {
      await changeCommand.parseAsync(['node', 'test', 'TEST-abc', '--move-to-project', 'DEST']);

      expect(mockClient.updateTask).not.toHaveBeenCalled();
    });

    it('should forward --state to moveTaskToProject as stateId override', async () => {
      await changeCommand.parseAsync([
        'node',
        'test',
        'TEST-abc',
        '--move-to-project',
        'DEST',
        '--state',
        'Doing',
      ]);

      expect(mockClient.moveTaskToProject).toHaveBeenCalledWith(
        'task-id-abc123',
        'DEST',
        expect.objectContaining({ stateId: 'Doing' })
      );
    });

    it('should forward --type to moveTaskToProject as typeId override', async () => {
      await changeCommand.parseAsync([
        'node',
        'test',
        'TEST-abc',
        '--move-to-project',
        'DEST',
        '--type',
        'Bug',
      ]);

      expect(mockClient.moveTaskToProject).toHaveBeenCalledWith(
        'task-id-abc123',
        'DEST',
        expect.objectContaining({ typeId: 'Bug' })
      );
    });
  });
});
