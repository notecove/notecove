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
    listCommand.setOptionValue('limit', 50);
    listCommand.setOptionValue('offset', 0);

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

  it('should surface an error requiring --project when the server rejects --state without a project', async () => {
    mockClient.listTasks.mockRejectedValue(
      new Error('Request failed: 400 {"error":"--state requires --project to be specified"}')
    );

    await expect(listCommand.parseAsync(['node', 'test', '--state', 'Doing'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('--state requires --project')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should surface a rich "State not found" error from the server, including valid state names', async () => {
    mockClient.listTasks.mockRejectedValue(
      new Error('State not found: "Bogus" for project proj-1. Valid states: To Do, Doing, Done')
    );

    await expect(listCommand.parseAsync(['node', 'test', '--state', 'Bogus'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('Valid states: To Do, Doing, Done')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should output JSON when --json flag is used', async () => {
    const mockTasks = [
      {
        id: 'task-1',
        title: 'JSON Task',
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
        stateName: 'To Do',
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
        state: { id: 'state-1', name: 'To Do', color: '#22C55E', isTerminal: false },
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

  it('should use default limit of 50', async () => {
    mockClient.listTasks.mockResolvedValue([]);

    await listCommand.parseAsync(['node', 'test']);

    expect(mockClient.listTasks).toHaveBeenCalledWith(expect.objectContaining({ limit: 50 }));
  });

  it('should pass --offset to listTasks', async () => {
    mockClient.listTasks.mockResolvedValue([]);

    await listCommand.parseAsync(['node', 'test', '--offset', '50']);

    expect(mockClient.listTasks).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 50, limit: 50 })
    );
  });

  it('should pass --limit and --offset together to listTasks', async () => {
    mockClient.listTasks.mockResolvedValue([]);

    await listCommand.parseAsync(['node', 'test', '--limit', '25', '--offset', '75']);

    expect(mockClient.listTasks).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 25, offset: 75 })
    );
  });

  it('should default offset to 0 when not specified', async () => {
    mockClient.listTasks.mockResolvedValue([]);

    await listCommand.parseAsync(['node', 'test']);

    expect(mockClient.listTasks).toHaveBeenCalledWith(expect.objectContaining({ offset: 0 }));
  });

  it('should include pagination note in --json-format output', async () => {
    listCommand.setOptionValue('jsonFormat', true);

    await listCommand.parseAsync(['node', 'test', '--json-format']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toMatch(/paginate|--offset/i);
    listCommand.setOptionValue('jsonFormat', undefined);
  });

  it('command description should mention default limit', () => {
    expect(listCommand.description()).toMatch(/limit.*50|50.*limit/i);
  });

  it('should document the real TaskCache field set in --json-format output', async () => {
    listCommand.setOptionValue('jsonFormat', true);

    await listCommand.parseAsync(['node', 'test', '--json-format']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    // typeNames (array) is the real field; typeName (singular) doesn't exist on TaskCache.
    expect(output).toMatch(/typeNames/);
    expect(output).not.toMatch(/^\s*typeName\s/m);
    for (const field of [
      'sdId',
      'deleted',
      'pinned',
      'projectId',
      'stateId',
      'typeId',
      'typeIds',
      'position',
      'assigneeId',
      'hasGrandchildren',
      'hasGreatGrandchildren',
      'discoveredFromCount',
      'commentCount',
      'state',
    ]) {
      expect(output).toMatch(new RegExp(field));
    }
    listCommand.setOptionValue('jsonFormat', undefined);
  });

  it('should show truncation warning when results equal the limit', async () => {
    const fiftyTasks = Array.from({ length: 50 }, (_, i) => ({
      id: `task-${i}`,
      title: `Task ${i}`,
      slug: { full: `TEST-${i}:abc`, short: `TEST-${i}` },
      stateColor: '#22C55E',
      priority: 3,
      blockerCount: 0,
    }));
    mockClient.listTasks.mockResolvedValue(fiftyTasks);

    await listCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toMatch(/limit reached|--offset/i);
  });

  it('should not show truncation warning when results are fewer than the limit', async () => {
    const fewTasks = Array.from({ length: 5 }, (_, i) => ({
      id: `task-${i}`,
      title: `Task ${i}`,
      slug: { full: `TEST-${i}:abc`, short: `TEST-${i}` },
      stateColor: '#22C55E',
      priority: 3,
      blockerCount: 0,
    }));
    mockClient.listTasks.mockResolvedValue(fewTasks);

    await listCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).not.toMatch(/limit reached/i);
  });

  it('should emit a valid JSON Schema when --json-schema flag is used', async () => {
    listCommand.setOptionValue('jsonSchema', true);

    await listCommand.parseAsync(['node', 'test', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.type).toBe('array');
    expect(printed.items.additionalProperties).toBe(false);
    expect(printed.items.properties).toHaveProperty('slug');
    listCommand.setOptionValue('jsonSchema', undefined);
  });

  it('should print --json output validated through printJson() with no data loss for a full realistic TaskCache-shaped fixture', async () => {
    const fullTask = {
      id: 'task-1',
      title: 'Test Task',
      sdId: 'sd-1',
      folderId: 'folder-1',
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
      contentPreview: 'Some preview text',
      slug: {
        full: 'TEST-abc:defghijklmnopqrs',
        short: 'TEST-abc',
        uniquePrefix: 'abc',
        rest: 'defghijklmnopqrs',
      },
      stateName: 'To Do',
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
      state: {
        id: 'state-1',
        name: 'To Do',
        color: '#22C55E',
        isTerminal: false,
      },
    };
    mockClient.listTasks.mockResolvedValue([fullTask]);

    await listCommand.parseAsync(['node', 'test', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed).toEqual([fullTask]);
  });

  it('truncation warning should suggest correct next-page offset', async () => {
    const fiftyTasks = Array.from({ length: 50 }, (_, i) => ({
      id: `task-${i}`,
      title: `Task ${i}`,
      slug: { full: `TEST-${i}:abc`, short: `TEST-${i}` },
      stateColor: '#22C55E',
      priority: 3,
      blockerCount: 0,
    }));
    mockClient.listTasks.mockResolvedValue(fiftyTasks);
    listCommand.setOptionValue('offset', 50);

    await listCommand.parseAsync(['node', 'test', '--offset', '50']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    // next offset = currentOffset(50) + results.length(50) = 100
    expect(output).toContain('100');
    listCommand.setOptionValue('offset', 0);
  });
});
