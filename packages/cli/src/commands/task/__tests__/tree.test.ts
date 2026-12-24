import { treeCommand } from '../tree';
import * as utils from '../../../utils/index';

jest.mock('../../../utils/index', () => {
  const actual = jest.requireActual('../../../utils/index');
  return {
    getConfigOrFail: jest.fn(),
    getClient: jest.fn(),
    getProjectSlug: actual.getProjectSlug,
    resolveSlugOrExit: jest.fn().mockResolvedValue('task-id-123'),
    coloredDot: actual.coloredDot,
    priorityBars: actual.priorityBars,
  };
});

describe('task tree command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;

  const baseTask = {
    id: 'task-id-123',
    title: 'Test Task',
    slug: { full: 'TEST-1', short: '1', uniquePrefix: 'TEST', rest: '1' },
    sdId: 'sd-1',
    folderId: 'folder-1',
    projectId: 'project-1',
    projectSlugPrefix: 'TEST',
    stateId: 'state-todo',
    stateName: 'Todo',
    stateColor: '#22C55E',
    isTerminal: false,
    priority: 3,
    typeId: null,
    typeIds: [],
    typeNames: [],
    assigneeId: null,
    parentTaskId: null,
    position: null,
    listPosition: 'a0',
    folderListPosition: null,
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    discoveredFromCount: 0,
    commentCount: 0,
    created: 1000000,
    modified: 2000000,
    deleted: false,
    pinned: false,
    contentPreview: '',
    state: { id: 'state-todo', name: 'Todo', color: '#22C55E', isTerminal: false },
  };

  beforeEach(() => {
    mockClient = {
      getTask: jest.fn().mockResolvedValue(baseTask),
      getChildTasks: jest.fn().mockResolvedValue([]),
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

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (treeCommand as any)._optionValues = {};
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
  });

  it('should emit a valid JSON Schema when --json-schema flag is used', async () => {
    await treeCommand.parseAsync(['node', 'test', 'TEST-1', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
    expect(printed.properties).toHaveProperty('children');
  });

  it('should print --json output validated through printJson() for a leaf node (no children key)', async () => {
    await treeCommand.parseAsync(['node', 'test', 'TEST-1', '--json']);

    const output = JSON.parse(
      consoleLogSpy.mock.calls[consoleLogSpy.mock.calls.length - 1][0] as string
    );
    expect(output.id).toBe('task-id-123');
    expect(output.children).toBeUndefined();
  });

  it('should print --json output with nested children when childCount > 0', async () => {
    const childTask = { ...baseTask, id: 'child-1', childCount: 0 };
    mockClient.getTask.mockImplementation((id: string) =>
      Promise.resolve(id === 'child-1' ? childTask : { ...baseTask, childCount: 1 })
    );
    mockClient.getChildTasks.mockResolvedValue([childTask]);

    await treeCommand.parseAsync(['node', 'test', 'TEST-1', '--json']);

    const output = JSON.parse(
      consoleLogSpy.mock.calls[consoleLogSpy.mock.calls.length - 1][0] as string
    );
    expect(output.children).toHaveLength(1);
    expect(output.children[0].id).toBe('child-1');
  });
});
