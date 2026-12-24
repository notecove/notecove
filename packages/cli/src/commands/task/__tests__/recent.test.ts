import { createRecentCommand } from '../recent';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

const MOCK_CONFIG = {
  version: 2,
  profileId: 'test',
  scope: {
    projects: { mode: 'all', allowedSlugs: [] },
    storage: { mode: 'all' },
  },
  sharedSecret: 'secret',
};

function makeTask(id: string, title: string, daysAgo: number) {
  const modified = Date.now() - daysAgo * 24 * 60 * 60 * 1000;
  return {
    id,
    title,
    sdId: 'sd-1',
    folderId: null,
    created: modified - 1000,
    modified,
    deleted: false,
    pinned: false,
    projectId: 'proj-1',
    stateId: 'state-1',
    priority: 3,
    typeId: null,
    typeIds: [],
    parentTaskId: null,
    position: null,
    listPosition: null,
    folderListPosition: null,
    assigneeId: null,
    contentPreview: '',
    stateName: 'Todo',
    stateColor: '#aaa',
    isTerminal: false,
    typeNames: [],
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    discoveredFromCount: 0,
    projectSlugPrefix: 'TEST',
    commentCount: 0,
    slug: { full: `TEST-${id}`, short: `TEST-${id}`, uniquePrefix: id, rest: '' },
    state: { id: 'state-1', name: 'Todo', color: '#aaa', isTerminal: false },
  };
}

describe('task recent command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let recentCommand: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    recentCommand = createRecentCommand();

    mockClient = createMockAPIClient({
      recentTasks: jest.fn().mockResolvedValue({ tasks: [] }),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: MOCK_CONFIG,
      path: '/path/.notecove',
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

  it('calls recentTasks with default hot-mode params', async () => {
    await recentCommand.parseAsync(['node', 'test']);

    expect(mockClient.recentTasks).toHaveBeenCalledWith(
      expect.objectContaining({ days: 7, limit: 20 })
    );
  });

  it('shows recently modified tasks in output', async () => {
    mockClient.recentTasks!.mockResolvedValue({
      tasks: [makeTask('t1', 'My Task', 1)],
    });

    await recentCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toContain('My Task');
  });

  it('uses --hot-days param', async () => {
    await recentCommand.parseAsync(['node', 'test', '--hot-days', '14']);

    expect(mockClient.recentTasks).toHaveBeenCalledWith(expect.objectContaining({ days: 14 }));
  });

  it('uses --limit param', async () => {
    await recentCommand.parseAsync(['node', 'test', '--limit', '5']);

    expect(mockClient.recentTasks).toHaveBeenCalledWith(expect.objectContaining({ limit: 5 }));
  });

  it('calls getColdTasks when --cold flag is used', async () => {
    await recentCommand.parseAsync(['node', 'test', '--cold']);

    expect(mockClient.recentTasks).toHaveBeenCalledWith(
      expect.objectContaining({ cold: true, coldDays: 30 })
    );
  });

  it('uses --cold-days param with --cold', async () => {
    await recentCommand.parseAsync(['node', 'test', '--cold', '--cold-days', '60']);

    expect(mockClient.recentTasks).toHaveBeenCalledWith(
      expect.objectContaining({ cold: true, coldDays: 60 })
    );
  });

  it('outputs JSON when --json flag is used', async () => {
    mockClient.recentTasks!.mockResolvedValue({
      tasks: [makeTask('t1', 'Recent Task', 1)],
    });

    await recentCommand.parseAsync(['node', 'test', '--json']);

    const jsonOutput = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(jsonOutput).toContain('"id"');
    expect(jsonOutput).toContain('"title"');
  });

  it('prints no results message when list is empty', async () => {
    mockClient.recentTasks!.mockResolvedValue({ tasks: [] });

    await recentCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toMatch(/no results|no tasks/i);
  });

  it('handles API errors gracefully', async () => {
    mockClient.recentTasks!.mockRejectedValue(new Error('Connection refused'));

    await expect(recentCommand.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Connection refused');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('shows both hot and cold sections when --hot --cold are both used', async () => {
    mockClient
      .recentTasks!.mockResolvedValueOnce({ tasks: [makeTask('hot-1', 'Hot Task', 2)] })
      .mockResolvedValueOnce({ tasks: [makeTask('cold-1', 'Cold Task', 45)] });

    await recentCommand.parseAsync(['node', 'test', '--hot', '--cold']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toContain('Hot Task');
    expect(output).toContain('Cold Task');
  });

  it('outputs a { hot, cold } wrapper for --json when both modes are requested', async () => {
    mockClient
      .recentTasks!.mockResolvedValueOnce({ tasks: [makeTask('hot-1', 'Hot Task', 2)] })
      .mockResolvedValueOnce({ tasks: [makeTask('cold-1', 'Cold Task', 45)] });

    await recentCommand.parseAsync(['node', 'test', '--hot', '--cold', '--json']);

    const jsonOutput = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    const parsed = JSON.parse(jsonOutput) as { hot: unknown[]; cold: unknown[] };
    expect(parsed.hot).toHaveLength(1);
    expect(parsed.cold).toHaveLength(1);
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema for the single-mode bare array of full TaskSummary tasks', async () => {
      await recentCommand.parseAsync(['node', 'test', '--json-schema']);

      expect(mockClient.recentTasks).not.toHaveBeenCalled();
      const output = (consoleLogSpy.mock.calls as string[][]).map((c) => c.join('')).join('');
      const printed = JSON.parse(output) as {
        $schema: string;
        items: { additionalProperties: boolean; properties: Record<string, unknown> };
      };
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.items.additionalProperties).toBe(false);
      expect(printed.items.properties).toHaveProperty('state');
      expect(printed.items.properties).toHaveProperty('stateName');
    });

    it('emits a { hot, cold } JSON Schema when --hot --cold are both passed', async () => {
      await recentCommand.parseAsync(['node', 'test', '--hot', '--cold', '--json-schema']);

      expect(mockClient.recentTasks).not.toHaveBeenCalled();
      const output = (consoleLogSpy.mock.calls as string[][]).map((c) => c.join('')).join('');
      const printed = JSON.parse(output) as {
        properties: { hot: unknown; cold: unknown };
        additionalProperties: boolean;
      };
      expect(printed.additionalProperties).toBe(false);
      expect(printed.properties).toHaveProperty('hot');
      expect(printed.properties).toHaveProperty('cold');
    });
  });
});
