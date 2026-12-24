import { createTaskHistoryCommand } from '../history';
import * as utils from '../../../utils/index';
import { Command } from 'commander';
import { createMockAPIClient } from '../../../__tests__/test-utils';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('task history command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  function createTestCommand(): Command {
    const parent = new Command('task');
    parent.addCommand(createTaskHistoryCommand());
    return parent;
  }

  beforeEach(() => {
    mockClient = createMockAPIClient({
      getTaskHistorySessions: jest.fn(),
      getTaskHistoryTags: jest.fn(),
      addTaskHistoryTag: jest.fn(),
      removeTaskHistoryTag: jest.fn(),
    });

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

  // ---------------------------------------------------------------------------
  // list
  // ---------------------------------------------------------------------------

  describe('list', () => {
    it('should list history sessions for a task', async () => {
      const mockSessions = [
        {
          id: 'session-1',
          startTime: 1000000,
          endTime: 1001000,
          tags: [],
          updateCount: 5,
          instanceIds: ['instance-1'],
        },
      ];
      mockClient.getTaskHistorySessions.mockResolvedValue(mockSessions);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'list', 'task-123']);

      expect(mockClient.getTaskHistorySessions).toHaveBeenCalledWith('task-123');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('session-1'));
    });

    it('should output JSON when --json flag is used', async () => {
      mockClient.getTaskHistorySessions.mockResolvedValue([
        {
          id: 'session-1',
          startTime: 1000000,
          endTime: 1001000,
          updateCount: 5,
          instanceIds: ['inst-A'],
          tags: [],
        },
      ]);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'list', 'task-123', '--json']);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"session-1"'));
    });

    it('should show message when no sessions found', async () => {
      mockClient.getTaskHistorySessions.mockResolvedValue([]);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'list', 'task-123']);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('No history'));
    });
  });

  // ---------------------------------------------------------------------------
  // tag list
  // ---------------------------------------------------------------------------

  describe('tag list', () => {
    it('should list revision tags for a task', async () => {
      const mockTags = [{ id: 'tag-1', name: 'v1.0', createdAt: 1000000 }];
      mockClient.getTaskHistoryTags.mockResolvedValue(mockTags);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'list', 'task-123']);

      expect(mockClient.getTaskHistoryTags).toHaveBeenCalledWith('task-123');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('tag-1'));
    });

    it('should output JSON when --json flag is used', async () => {
      mockClient.getTaskHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v1.0', createdAt: 1000000 },
      ]);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'list', 'task-123', '--json']);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "tag-1"'));
    });

    it('should show message when no tags found', async () => {
      mockClient.getTaskHistoryTags.mockResolvedValue([]);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'list', 'task-123']);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('No tags'));
    });
  });

  // ---------------------------------------------------------------------------
  // tag add
  // ---------------------------------------------------------------------------

  describe('tag add', () => {
    it('should add a revision tag at the current state', async () => {
      mockClient.addTaskHistoryTag.mockResolvedValue({ id: 'tag-new', name: 'v3.0' });

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'add', 'task-123', 'v3.0']);

      expect(mockClient.addTaskHistoryTag).toHaveBeenCalledWith('task-123', 'v3.0');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('tag-new'));
    });

    it('should add a tag at a specific timestamp', async () => {
      mockClient.addTaskHistoryTag.mockResolvedValue({ id: 'tag-new', name: 'v3.0' });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'history',
        'tag',
        'add',
        'task-123',
        'v3.0',
        '--at',
        '1500000',
      ]);

      expect(mockClient.addTaskHistoryTag).toHaveBeenCalledWith('task-123', 'v3.0', 1500000);
    });
  });

  // ---------------------------------------------------------------------------
  // tag remove
  // ---------------------------------------------------------------------------

  describe('tag remove', () => {
    it('should remove a revision tag by ID', async () => {
      mockClient.removeTaskHistoryTag.mockResolvedValue({ success: true });

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'remove', 'task-123', 'tag-1']);

      expect(mockClient.removeTaskHistoryTag).toHaveBeenCalledWith('task-123', 'tag-1');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Removed'));
    });

    it('should remove a revision tag by --name when unambiguous', async () => {
      mockClient.getTaskHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v1.0', createdAt: 1000 },
        { id: 'tag-2', name: 'v2.0', createdAt: 2000 },
      ]);
      mockClient.removeTaskHistoryTag.mockResolvedValue({ success: true });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'history',
        'tag',
        'remove',
        'task-123',
        '--name',
        'v1.0',
      ]);

      expect(mockClient.removeTaskHistoryTag).toHaveBeenCalledWith('task-123', 'tag-1');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Removed'));
    });

    it('should error when --name matches multiple tags', async () => {
      mockClient.getTaskHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v1.0', createdAt: 1000 },
        { id: 'tag-2', name: 'v1.0', createdAt: 2000 },
      ]);

      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'history', 'tag', 'remove', 'task-123', '--name', 'v1.0'])
      ).rejects.toThrow();

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('ambiguous'));
    });

    it('should error when --name matches no tags', async () => {
      mockClient.getTaskHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v2.0', createdAt: 1000 },
      ]);

      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'history', 'tag', 'remove', 'task-123', '--name', 'v1.0'])
      ).rejects.toThrow();

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('No tag'));
    });

    it('should error when neither tag-id nor --name is provided', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'history', 'tag', 'remove', 'task-123'])
      ).rejects.toThrow();
    });
  });

  // ---------------------------------------------------------------------------
  // --json-schema output
  // ---------------------------------------------------------------------------

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema for history list', async () => {
      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'list', 'task-123', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.items.additionalProperties).toBe(false);
      expect(printed.items.properties).toHaveProperty('updateCount');
      expect(printed.items.properties).not.toHaveProperty('updates');
      expect(printed.items.properties).not.toHaveProperty('parallelBranches');
      expect(mockClient.getTaskHistorySessions).not.toHaveBeenCalled();
    });

    it('emits a valid JSON Schema for history tag list', async () => {
      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'list', 'task-123', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.items.additionalProperties).toBe(false);
      expect(printed.items.properties).toHaveProperty('createdAt');
      expect(printed.items.properties).not.toHaveProperty('stateVector');
      expect(mockClient.getTaskHistoryTags).not.toHaveBeenCalled();
    });
  });
});
