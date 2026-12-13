import { createRecentCommand } from '../recent';
import * as utils from '../../utils/index';
import { createMockAPIClient } from '../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../utils/index', () => ({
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

function makeNote(id: string, title: string, daysAgo: number) {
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
    contentPreview: '',
    listPosition: null,
    folderListPosition: null,
  };
}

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
    projectSlugPrefix: 'PROJ',
    commentCount: 0,
    slug: { full: `PROJ-${id}`, short: `PROJ-${id}`, uniquePrefix: id, rest: '' },
    state: { id: 'state-1', name: 'Todo', color: '#aaa', isTerminal: false },
  };
}

describe('unified recent command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let recentCommand: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    recentCommand = createRecentCommand();

    mockClient = createMockAPIClient({
      recent: jest.fn().mockResolvedValue({ notes: [], tasks: [] }),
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

  it('calls recent with default hot-mode params', async () => {
    await recentCommand.parseAsync(['node', 'test']);

    expect(mockClient.recent).toHaveBeenCalledWith(expect.objectContaining({ days: 7, limit: 20 }));
  });

  it('shows both notes and tasks in output', async () => {
    mockClient.recent!.mockResolvedValue({
      notes: [makeNote('note-1', 'Recent Note', 1)],
      tasks: [makeTask('task-1', 'Recent Task', 2)],
    });

    await recentCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toContain('Recent Note');
    expect(output).toContain('Recent Task');
  });

  it('uses --hot-days param', async () => {
    await recentCommand.parseAsync(['node', 'test', '--hot-days', '14']);

    expect(mockClient.recent).toHaveBeenCalledWith(expect.objectContaining({ days: 14 }));
  });

  it('uses --limit param', async () => {
    await recentCommand.parseAsync(['node', 'test', '--limit', '10']);

    expect(mockClient.recent).toHaveBeenCalledWith(expect.objectContaining({ limit: 10 }));
  });

  it('passes cold params when --cold is used', async () => {
    await recentCommand.parseAsync(['node', 'test', '--cold']);

    expect(mockClient.recent).toHaveBeenCalledWith(
      expect.objectContaining({ cold: true, coldDays: 30 })
    );
  });

  it('uses --cold-days param with --cold', async () => {
    await recentCommand.parseAsync(['node', 'test', '--cold', '--cold-days', '90']);

    expect(mockClient.recent).toHaveBeenCalledWith(
      expect.objectContaining({ cold: true, coldDays: 90 })
    );
  });

  it('outputs JSON when --json flag is used', async () => {
    mockClient.recent!.mockResolvedValue({
      notes: [makeNote('n1', 'A Note', 1)],
      tasks: [makeTask('t1', 'A Task', 1)],
    });

    await recentCommand.parseAsync(['node', 'test', '--json']);

    const jsonOutput = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(jsonOutput).toContain('"notes"');
    expect(jsonOutput).toContain('"tasks"');
  });

  it('prints no results message when both lists are empty', async () => {
    mockClient.recent!.mockResolvedValue({ notes: [], tasks: [] });

    await recentCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toMatch(/no results/i);
  });

  it('handles API errors gracefully', async () => {
    mockClient.recent!.mockRejectedValue(new Error('Connection refused'));

    await expect(recentCommand.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Connection refused');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('shows both hot and cold sections when --hot --cold are both used', async () => {
    mockClient
      .recent!.mockResolvedValueOnce({
        notes: [makeNote('hot-note', 'Hot Note', 2)],
        tasks: [makeTask('hot-task', 'Hot Task', 2)],
      })
      .mockResolvedValueOnce({
        notes: [makeNote('cold-note', 'Cold Note', 45)],
        tasks: [makeTask('cold-task', 'Cold Task', 45)],
      });

    await recentCommand.parseAsync(['node', 'test', '--hot', '--cold']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toContain('Hot Note');
    expect(output).toContain('Cold Note');
  });

  it('outputs a { hot, cold } wrapper for --json when both modes are requested', async () => {
    mockClient
      .recent!.mockResolvedValueOnce({
        notes: [makeNote('hot-note', 'Hot Note', 2)],
        tasks: [makeTask('hot-task', 'Hot Task', 2)],
      })
      .mockResolvedValueOnce({
        notes: [makeNote('cold-note', 'Cold Note', 45)],
        tasks: [makeTask('cold-task', 'Cold Task', 45)],
      });

    await recentCommand.parseAsync(['node', 'test', '--hot', '--cold', '--json']);

    const jsonOutput = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    const parsed = JSON.parse(jsonOutput) as {
      hot: { notes: unknown[]; tasks: unknown[] };
      cold: { notes: unknown[]; tasks: unknown[] };
    };
    expect(parsed.hot.notes).toHaveLength(1);
    expect(parsed.hot.tasks).toHaveLength(1);
    expect(parsed.cold.notes).toHaveLength(1);
    expect(parsed.cold.tasks).toHaveLength(1);
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema for the single-mode { notes, tasks } shape', async () => {
      await recentCommand.parseAsync(['node', 'test', '--json-schema']);

      expect(mockClient.recent).not.toHaveBeenCalled();
      const output = (consoleLogSpy.mock.calls as string[][]).map((c) => c.join('')).join('');
      const printed = JSON.parse(output) as {
        $schema: string;
        additionalProperties: boolean;
        properties: Record<string, unknown>;
      };
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(printed.properties).toHaveProperty('notes');
      expect(printed.properties).toHaveProperty('tasks');
    });

    it('emits a { hot, cold } JSON Schema when --hot --cold are both passed', async () => {
      await recentCommand.parseAsync(['node', 'test', '--hot', '--cold', '--json-schema']);

      expect(mockClient.recent).not.toHaveBeenCalled();
      const output = (consoleLogSpy.mock.calls as string[][]).map((c) => c.join('')).join('');
      const printed = JSON.parse(output) as {
        additionalProperties: boolean;
        properties: { hot: unknown; cold: unknown };
      };
      expect(printed.additionalProperties).toBe(false);
      expect(printed.properties).toHaveProperty('hot');
      expect(printed.properties).toHaveProperty('cold');
    });
  });
});
