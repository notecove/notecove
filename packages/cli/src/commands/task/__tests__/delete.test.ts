import { createDeleteCommand } from '../delete';
import * as utils from '../../../utils/index';
import type { Command } from 'commander';

// Mock readline/promises to prevent actual stdin reads in tests
jest.mock('readline/promises', () => ({
  createInterface: jest.fn().mockReturnValue({
    question: jest.fn().mockResolvedValue(''),
    close: jest.fn(),
  }),
}));

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn(),
  resolveSlugOrExit: jest.fn(),
  resolveTaskOrExit: jest.fn(),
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
  id: 'task-abc123',
  title: 'Task To Delete',
  sdId: 'sd-1',
  folderId: null,
  created: 1700000000000,
  modified: 1700000000000,
  deleted: false,
  pinned: false,
  projectId: 'proj-1',
  projectSlugPrefix: 'TEST',
  stateId: 'state-1',
  priority: 3,
  typeId: null,
  typeIds: [],
  parentTaskId: null,
  position: null,
  listPosition: 'a0',
  folderListPosition: null,
  assigneeId: null,
  contentPreview: '',
  slug: { full: 'TEST-abc:123', short: 'TEST-abc', uniquePrefix: 'abc', rest: '123' },
  stateName: 'Todo',
  stateColor: '#22C55E',
  isTerminal: false,
  typeNames: [],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  state: { id: 'state-1', name: 'Todo', color: '#22C55E', isTerminal: false },
};

describe('task delete command', () => {
  let cmd: Command;
  let mockClient: { getTask: jest.Mock; deleteTask: jest.Mock };
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    cmd = createDeleteCommand();

    mockClient = {
      getTask: jest.fn().mockResolvedValue(mockTask),
      deleteTask: jest.fn().mockResolvedValue(undefined),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: mockConfig,
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.getProjectSlug as jest.Mock).mockReturnValue('TEST');
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue('task-abc123');
    (utils.resolveTaskOrExit as jest.Mock).mockResolvedValue(mockTask);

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

  it('should output JSON with the deleted task object when --json and --force are used', async () => {
    await cmd.parseAsync(['node', 'test', 'TEST-abc', '--force', '--json']);

    expect(mockClient.deleteTask).toHaveBeenCalledWith('task-abc123');

    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output);
    expect(parsed.id).toBe('task-abc123');
    expect(parsed.title).toBe('Task To Delete');
  });

  it('should skip interactive prompt when --json is used (implies --force)', async () => {
    await cmd.parseAsync(['node', 'test', 'TEST-abc', '--json']);

    expect(mockClient.deleteTask).toHaveBeenCalledWith('task-abc123');
  });

  it('should delete task with --force without JSON output', async () => {
    await cmd.parseAsync(['node', 'test', 'TEST-abc', '--force']);

    expect(mockClient.deleteTask).toHaveBeenCalledWith('task-abc123');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('deleted'));
  });

  it('should handle errors gracefully', async () => {
    mockClient.deleteTask.mockRejectedValue(new Error('Delete failed'));

    await expect(cmd.parseAsync(['node', 'test', 'TEST-abc', '--force'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Delete failed');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should delete without confirmation when stdin is not a TTY', async () => {
    // Simulate non-TTY stdin (piped input)
    Object.defineProperty(process.stdin, 'isTTY', { value: undefined, configurable: true });

    try {
      await cmd.parseAsync(['node', 'test', 'TEST-abc']);

      expect(mockClient.deleteTask).toHaveBeenCalledWith('task-abc123');
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
    }
  });

  it('should emit a valid JSON Schema when --json-schema flag is used', async () => {
    await cmd.parseAsync(['node', 'test', 'TEST-abc', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
    expect(printed.properties).toHaveProperty('slug');
  });

  it('should print --json output validated through printJson() with no data loss for a full realistic TaskCache-shaped fixture', async () => {
    await cmd.parseAsync(['node', 'test', 'TEST-abc', '--force', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed).toEqual(mockTask);
  });
});
