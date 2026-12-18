import { createSnapshotCommand } from '../snapshot';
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
  scope: { projects: { mode: 'all', allowedSlugs: [] }, storage: { mode: 'all' } },
  sharedSecret: 'secret',
};

const EMPTY_SNAPSHOT = {
  generatedAt: '2025-04-14T00:00:00.000Z',
  window: { hotDays: 7, coldDays: 30 },
  hot: [],
  cold: [],
  wings: [],
};

function makeHotNote(id: string, title: string) {
  return {
    id,
    title,
    type: 'note',
    modified: new Date().toISOString(),
    momentumScore: 9,
    editCount: 1,
    openCount: 0,
    preview: '',
  };
}

function makeHotTask(id: string, title: string) {
  return {
    id,
    title,
    type: 'task',
    modified: new Date().toISOString(),
    momentumScore: 6,
    editCount: 0,
    openCount: 0,
    slug: `PROJ-${id}`,
    stateName: 'Doing',
    stateColor: '#3B82F6',
    preview: '',
  };
}

describe('context snapshot command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let snapshotCommand: Command;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    snapshotCommand = createSnapshotCommand();

    mockClient = createMockAPIClient({
      contextSnapshot: jest.fn().mockResolvedValue(EMPTY_SNAPSHOT),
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

  it('calls contextSnapshot with default params', async () => {
    await snapshotCommand.parseAsync(['node', 'test']);

    expect(mockClient.contextSnapshot).toHaveBeenCalledWith({});
  });

  it('passes hot_days when --hot-days is given', async () => {
    await snapshotCommand.parseAsync(['node', 'test', '--hot-days', '14']);

    expect(mockClient.contextSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ hotDays: 14 })
    );
  });

  it('passes cold_days when --cold-days is given', async () => {
    await snapshotCommand.parseAsync(['node', 'test', '--cold-days', '60']);

    expect(mockClient.contextSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ coldDays: 60 })
    );
  });

  it('passes limit when --limit is given', async () => {
    await snapshotCommand.parseAsync(['node', 'test', '--limit', '10']);

    expect(mockClient.contextSnapshot).toHaveBeenCalledWith(expect.objectContaining({ limit: 10 }));
  });

  it('outputs JSON when --json flag is used', async () => {
    mockClient.contextSnapshot!.mockResolvedValue({
      ...EMPTY_SNAPSHOT,
      hot: [makeHotNote('note-1', 'Hot Note')],
    });

    await snapshotCommand.parseAsync(['node', 'test', '--json']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain('"hot"');
    expect(output).toContain('"generatedAt"');
  });

  it('--json-schema prints the ContextSnapshotSchema and never calls the client (gh#123)', async () => {
    await snapshotCommand.parseAsync(['node', 'test', '--json-schema']);

    expect(mockClient.contextSnapshot).not.toHaveBeenCalled();
    const printed = JSON.parse(consoleLogSpy.mock.calls[0]![0] as string) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.properties.hot).toBeDefined();
    expect(printed.properties.wings).toBeDefined();
  });

  it('shows hot notes in text output', async () => {
    mockClient.contextSnapshot!.mockResolvedValue({
      ...EMPTY_SNAPSHOT,
      hot: [makeHotNote('note-1', 'My Hot Note')],
    });

    await snapshotCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain('My Hot Note');
  });

  it('shows hot tasks with slug in text output', async () => {
    mockClient.contextSnapshot!.mockResolvedValue({
      ...EMPTY_SNAPSHOT,
      hot: [makeHotTask('task-1', 'My Hot Task')],
    });

    await snapshotCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain('My Hot Task');
    expect(output).toContain('PROJ-task-1');
  });

  it('shows cold section header when cold items exist', async () => {
    mockClient.contextSnapshot!.mockResolvedValue({
      ...EMPTY_SNAPSHOT,
      cold: [
        {
          id: 'cold-1',
          title: 'Stale Note',
          type: 'note',
          modified: new Date().toISOString(),
          daysSinceActivity: 45,
          preview: '',
        },
      ],
    });

    await snapshotCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain('Stale Note');
  });

  it('prints no activity message when hot and cold are empty', async () => {
    await snapshotCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toMatch(/no.*activity|nothing/i);
  });

  it('shows wings when present (real server shape: label + items with id/title/type)', async () => {
    // The real GET /cli/context/snapshot handler returns wings as
    // {label, items: [{id, title, type}]} — not {itemIds, items: [{itemId, itemType}]}
    // as earlier guessed (gh#123 Phase 12). Using the real shape here is itself a
    // regression test: the old shape made `wing.itemIds.length` throw whenever a wing
    // was present, since real wings never have an itemIds field.
    mockClient.contextSnapshot!.mockResolvedValue({
      ...EMPTY_SNAPSHOT,
      hot: [makeHotNote('note-a', 'Note A'), makeHotNote('note-b', 'Note B')],
      wings: [
        {
          label: 'Note A',
          items: [
            { id: 'note-a', title: 'Note A', type: 'note' },
            { id: 'note-b', title: 'Note B', type: 'note' },
          ],
        },
      ],
    });

    await snapshotCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][]).map((a) => a.join(' ')).join('\n');
    expect(output).toContain('Note A');
    expect(output).toContain('Note B');
  });

  it('does not crash on a single-item wing (real shape has no itemIds field)', async () => {
    mockClient.contextSnapshot!.mockResolvedValue({
      ...EMPTY_SNAPSHOT,
      hot: [makeHotNote('note-a', 'Note A')],
      wings: [{ label: 'Note A', items: [{ id: 'note-a', title: 'Note A', type: 'note' }] }],
    });

    await expect(snapshotCommand.parseAsync(['node', 'test'])).resolves.not.toThrow();
  });
});
