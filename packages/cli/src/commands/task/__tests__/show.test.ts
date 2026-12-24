import { showCommand } from '../show';
import * as utils from '../../../utils/index';

// Mock dependencies. getProjectSlug uses the REAL implementation (not mocked) so that
// integration-style tests below exercise the actual --project gating logic; only
// resolveSlugOrExit (which needs a live client) and the config/client getters are mocked.
jest.mock('../../../utils/index', () => {
  const actual = jest.requireActual('../../../utils/index');
  return {
    getConfigOrFail: jest.fn(),
    getClient: jest.fn(),
    getProjectSlug: actual.getProjectSlug,
    resolveSlugOrExit: jest.fn().mockResolvedValue('task-id-123'),
  };
});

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
    });

    await showCommand.parseAsync(['node', 'test', 'TEST-1', '--format', 'markdown', '--json']);

    expect(mockClient.getTask).toHaveBeenCalledWith('task-id-123', 'markdown', undefined, true);
    const output = JSON.parse(
      consoleLogSpy.mock.calls[consoleLogSpy.mock.calls.length - 1][0] as string
    );
    expect(output.description).toBe('Task description');
  });

  it('should strip description when --format json is explicitly combined with --json', async () => {
    mockClient.getTask.mockResolvedValue({
      ...baseTask,
      description: 'Task description',
      contentJson: { type: 'doc' },
    });

    await showCommand.parseAsync(['node', 'test', 'TEST-1', '--format', 'json', '--json']);

    const output = JSON.parse(
      consoleLogSpy.mock.calls[consoleLogSpy.mock.calls.length - 1][0] as string
    );
    expect(output.description).toBeUndefined();
    expect(output.contentJson).toEqual({ type: 'doc' });
  });

  it('should default to format=json when bare --json is used (no --format)', async () => {
    mockClient.getTask.mockResolvedValue({
      ...baseTask,
      description: 'Task description',
      contentJson: { type: 'doc' },
    });

    await showCommand.parseAsync(['node', 'test', 'TEST-1', '--json']);

    expect(mockClient.getTask).toHaveBeenCalledWith('task-id-123', 'json', undefined, true);
    const output = JSON.parse(
      consoleLogSpy.mock.calls[consoleLogSpy.mock.calls.length - 1][0] as string
    );
    expect(output.description).toBeUndefined();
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

  describe('project and type display (real field names)', () => {
    it('should show the project slug prefix instead of "Unknown"', async () => {
      await showCommand.parseAsync(['node', 'test', 'TEST-1']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      expect(output).toContain('Project:  TEST');
      expect(output).not.toContain('Unknown');
    });

    it('should show a Type line listing typeNames when present', async () => {
      mockClient.getTask.mockResolvedValue({ ...baseTask, typeNames: ['Bug', 'Feature'] });

      await showCommand.parseAsync(['node', 'test', 'TEST-1']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
      expect(output).toContain('Type:     Bug, Feature');
    });
  });

  it('should document the real field set in --json-format output', async () => {
    await showCommand.parseAsync(['node', 'test', '--json-format']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    // `contentText` doesn't exist on the real response — the field is `description`
    // (or `contentJson` when JSON content format is requested).
    expect(output).not.toMatch(/contentText/);
    // Base fields are inherited from TaskSummary (task list --json-format) — this doc
    // should reference that rather than re-documenting every TaskSummary field.
    expect(output).toMatch(/TaskSummary/);
    for (const field of [
      'description',
      'contentJson',
      'parent',
      'children',
      'blockers',
      'discoveredFrom',
    ]) {
      expect(output).toMatch(new RegExp(field));
    }
  });

  it('should emit a valid JSON Schema when --json-schema flag is used', async () => {
    await showCommand.parseAsync(['node', 'test', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
    expect(printed.properties).toHaveProperty('comments');
    expect(printed.required).toContain('comments');
  });

  it('should print --json output validated through printJson() with parent/children/blockers/discoveredFrom/comments populated', async () => {
    mockClient.getTask.mockResolvedValue({
      ...baseTask,
      parentTaskId: 'parent-1',
      childCount: 1,
      blockerCount: 1,
      discoveredFromCount: 1,
    });
    mockClient.getChildTasks.mockResolvedValue([{ ...baseTask, id: 'child-1' }]);
    mockClient.getBlockingTasks.mockResolvedValue([{ ...baseTask, id: 'blocker-1' }]);
    mockClient.getDiscoveredFromTasks.mockResolvedValue([{ ...baseTask, id: 'source-1' }]);
    mockClient.getTaskComments.mockResolvedValue([
      {
        id: 'thread-1',
        noteId: 'task-id-123',
        originalText: 'x',
        authorId: 'u1',
        authorName: 'Drew',
        authorHandle: 'drew',
        content: 'hi',
        created: 1,
        modified: 1,
        resolved: false,
        resolvedBy: null,
        resolvedAt: null,
        replies: [],
      },
    ]);

    await showCommand.parseAsync(['node', 'test', 'TEST-1', '--json']);

    const output = JSON.parse(
      consoleLogSpy.mock.calls[consoleLogSpy.mock.calls.length - 1][0] as string
    );
    expect(output.parent.id).toBe('task-id-123');
    expect(output.children).toHaveLength(1);
    expect(output.blockers).toHaveLength(1);
    expect(output.discoveredFrom).toHaveLength(1);
    expect(output.comments).toHaveLength(1);
  });

  // ---------------------------------------------------------------------------
  // Bare full task ID without --project (real getProjectSlug, multi-project auth)
  // ---------------------------------------------------------------------------

  describe('bare full task ID without --project', () => {
    beforeEach(() => {
      (utils.getConfigOrFail as jest.Mock).mockReturnValue({
        config: {
          version: 2,
          profileId: 'test',
          scope: {
            projects: { mode: 'allowlist', allowedSlugs: ['NOTE', 'CLAU'] },
            storage: { mode: 'all' },
          },
          sharedSecret: 'secret',
          projectSlugPrefix: '',
        },
        path: '/path/to/.notecove',
      });
    });

    it('resolves a bare 26-char full task ID with no --project flag', async () => {
      await showCommand.parseAsync(['node', 'test', '01ARZ3NDEKTSV4RRFFQ69G5FAV']);

      expect(processExitSpy).not.toHaveBeenCalled();
      expect(utils.resolveSlugOrExit).toHaveBeenCalledWith(
        expect.anything(),
        '01ARZ3NDEKTSV4RRFFQ69G5FAV',
        ''
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Test Task'));
    });

    it('resolves a bare colon-embedded ID with no --project flag', async () => {
      await showCommand.parseAsync(['node', 'test', 'abc:defghijklmnopqrstuv12']);

      expect(processExitSpy).not.toHaveBeenCalled();
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Test Task'));
    });
  });
});
