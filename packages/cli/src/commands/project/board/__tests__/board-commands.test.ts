import { boardCommand } from '../index';
import {
  BOARD_LIST_FORMAT,
  BOARD_SHOW_FORMAT,
  BOARD_CREATE_FORMAT,
  BOARD_CHANGE_FORMAT,
  PROJECT_CHANGE_FORMAT,
} from '../../../../utils/json-format';
import * as utils from '../../../../utils/index';
import { createMockAPIClient } from '../../../../__tests__/test-utils';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

jest.mock('../../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

const board = {
  id: 'b1',
  name: 'Triage',
  boardType: 'custom' as const,
  columns: [
    { id: 'c1', name: 'Urgent', filter: '{"priorities":[1,2]}', order: 0 },
    { id: 'c2', name: 'Rest', order: 1 },
  ],
};
const project = { id: 'p1', slugPrefix: 'TEST', boards: [board] };

function resetOptions(cmd: { commands: unknown[]; _optionValues?: unknown }) {
  // Commander keeps option values on the singleton between parseAsync calls
  cmd._optionValues = {};
  for (const sub of cmd.commands as Array<typeof cmd>) resetOptions(sub);
}

describe('project board commands', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let out: jest.SpyInstance;
  let err: jest.SpyInstance;

  const run = (...args: string[]) => boardCommand.parseAsync(['node', 'test', ...args]);
  const printed = () => out.mock.calls.map((c) => String(c[0])).join('\n');

  beforeEach(() => {
    resetOptions(boardCommand as never);
    client = createMockAPIClient({
      getProject: jest.fn().mockResolvedValue(project),
      changeProject: jest.fn().mockResolvedValue({ success: true, board }),
    });
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: {}, path: '/x' });
    (utils.getClient as jest.Mock).mockResolvedValue(client);
    out = jest.spyOn(console, 'log').mockImplementation();
    err = jest.spyOn(console, 'error').mockImplementation();
    jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  describe('list', () => {
    it('prints board ids, names, types and column counts', async () => {
      await run('list', 'TEST');
      expect(client.getProject).toHaveBeenCalledWith('TEST');
      expect(printed()).toContain('b1');
      expect(printed()).toContain('Triage');
      expect(printed()).toContain('custom');
    });

    it('--json prints the boards array', async () => {
      await run('list', 'TEST', '--json');
      expect(JSON.parse(out.mock.calls[0]![0] as string)).toEqual([board]);
    });
  });

  describe('show', () => {
    it('prints columns with ids and filter summaries', async () => {
      await run('show', 'TEST', 'b1');
      const text = printed();
      expect(text).toContain('c1');
      expect(text).toContain('priorities=1,2');
      expect(text).toContain('(all tasks)');
    });

    it('prints the sort of a sorted column', async () => {
      const sorted = {
        ...board,
        columns: [
          {
            id: 'c1',
            name: 'Urgent',
            order: 0,
            sort: JSON.stringify({ criteria: [{ key: 'priority', direction: 'asc' }] }),
          },
        ],
      };
      client.getProject.mockResolvedValue({ ...project, boards: [sorted] });
      await run('show', 'TEST', 'b1');
      expect(printed()).toContain('sort: priority:asc');
    });

    it('errors for an unknown board id', async () => {
      await expect(run('show', 'TEST', 'nope')).rejects.toThrow('process.exit');
      expect(err.mock.calls.flat().join(' ')).toContain('nope');
    });
  });

  describe('create', () => {
    it('defaults to a state-based board and sends no ids', async () => {
      await run('create', 'TEST', '--name', 'Flow');
      expect(client.changeProject).toHaveBeenCalledWith('TEST', {
        operation: 'addBoard',
        board: { name: 'Flow', boardType: 'state-based' },
      });
      expect(printed()).toContain('b1'); // server-generated id is shown
    });

    it('creates a custom board from --columns-file', async () => {
      // A unique dir (not a `Date.now()`-named file in the shared OS tmpdir) avoids a
      // cross-process collision: two CI runs for different worktrees can share the same
      // millisecond timestamp, so one process's cleanup rm() can race the other's read.
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-board-cols-'));
      const file = path.join(dir, 'cols.json');
      await fs.writeFile(file, JSON.stringify([{ name: 'A', filter: { priorities: [1] } }]));
      await run('create', 'TEST', '--name', 'C', '--type', 'custom', '--columns-file', file);
      expect(client.changeProject).toHaveBeenCalledWith('TEST', {
        operation: 'addBoard',
        board: {
          name: 'C',
          boardType: 'custom',
          columns: [{ name: 'A', filter: { priorities: [1] } }],
        },
      });
      await fs.rm(dir, { recursive: true, force: true });
    });

    it('requires --name and validates --type', async () => {
      await expect(run('create', 'TEST')).rejects.toThrow();
      await expect(run('create', 'TEST', '--name', 'x', '--type', 'weird')).rejects.toThrow(
        'process.exit'
      );
      expect(client.changeProject).not.toHaveBeenCalled();
    });

    it('prints server warnings', async () => {
      client.changeProject.mockResolvedValue({ success: true, board, warnings: ['Unknown key'] });
      await run('create', 'TEST', '--name', 'W');
      expect(err.mock.calls.flat().join(' ')).toContain('Unknown key');
    });

    it('--json prints the raw response', async () => {
      await run('create', 'TEST', '--name', 'J', '--json');
      expect(JSON.parse(out.mock.calls[0]![0] as string).board.id).toBe('b1');
    });
  });

  describe('duplicate', () => {
    it('sends boardId with no column ids and lets the server build the copy', async () => {
      await run('duplicate', 'TEST', 'b1');
      expect(client.changeProject).toHaveBeenCalledWith('TEST', {
        operation: 'duplicateBoard',
        boardId: 'b1',
      });
      // Server-provided copy (from the shared `board` fixture) is what gets printed
      expect(printed()).toContain('b1');
      expect(client.getProject).not.toHaveBeenCalled();
    });

    it('--name is passed through to the server', async () => {
      await run('duplicate', 'TEST', 'b1', '--name', 'My Copy');
      expect(client.changeProject).toHaveBeenCalledWith('TEST', {
        operation: 'duplicateBoard',
        boardId: 'b1',
        name: 'My Copy',
      });
    });

    it('--json prints the raw response', async () => {
      await run('duplicate', 'TEST', 'b1', '--json');
      expect(JSON.parse(out.mock.calls[0]![0] as string).board.id).toBe('b1');
    });

    it('errors for an unknown board id (server-side 404)', async () => {
      client.changeProject.mockRejectedValue(new Error('Board not found: nope'));
      await expect(run('duplicate', 'TEST', 'nope')).rejects.toThrow('process.exit');
      expect(err.mock.calls.flat().join(' ')).toContain('nope');
    });

    it('--json-format prints the format doc without calling the client', async () => {
      await run('duplicate', '--json-format');
      expect(printed()).toContain('project board duplicate');
      expect(client.getProject).not.toHaveBeenCalled();
      expect(client.changeProject).not.toHaveBeenCalled();
    });
  });

  describe('change', () => {
    it('renames a board', async () => {
      await run('change', 'TEST', 'b1', '--name', 'New');
      expect(client.changeProject).toHaveBeenCalledWith('TEST', {
        operation: 'updateBoard',
        boardId: 'b1',
        updates: { name: 'New' },
      });
    });

    it('adds a filtered column', async () => {
      await run(
        'change',
        'TEST',
        'b1',
        '--add-column',
        'Bugs',
        '--filter-priority',
        '1,2',
        '--filter-json',
        '{"isTerminal":false}',
        '--color',
        '#FF0000'
      );
      expect(client.changeProject).toHaveBeenCalledWith('TEST', {
        operation: 'addColumn',
        boardId: 'b1',
        column: {
          name: 'Bugs',
          color: '#FF0000',
          filter: { isTerminal: false, priorities: [1, 2] },
        },
      });
    });

    it('adds a column with relative-date filter flags', async () => {
      await run(
        'change',
        'TEST',
        'b1',
        '--add-column',
        'Recently Done',
        '--filter-terminal',
        '--filter-modified-within-days',
        '7'
      );
      expect(client.changeProject).toHaveBeenCalledWith('TEST', {
        operation: 'addColumn',
        boardId: 'b1',
        column: {
          name: 'Recently Done',
          filter: { isTerminal: true, modifiedWithinDays: 7 },
        },
      });
    });

    it('adds a state column with --state-id', async () => {
      await run('change', 'TEST', 'b1', '--add-column', 'Doing', '--state-id', 's2');
      expect(client.changeProject.mock.calls[0][1].column).toEqual({
        name: 'Doing',
        stateId: 's2',
      });
    });

    it('updates a column (name, order, filter) and can clear its filter', async () => {
      await run(
        'change',
        'TEST',
        'b1',
        '--update-column',
        'c1',
        '--column-name',
        'Hot',
        '--order',
        '3',
        '--filter-priority',
        '1'
      );
      expect(client.changeProject).toHaveBeenLastCalledWith('TEST', {
        operation: 'updateColumn',
        boardId: 'b1',
        columnId: 'c1',
        updates: { name: 'Hot', order: 3, filter: { priorities: [1] } },
      });
      resetOptions(boardCommand as never);
      await run('change', 'TEST', 'b1', '--update-column', 'c1', '--clear-filter');
      expect(client.changeProject.mock.calls[1][1].updates).toEqual({ filter: null });
    });

    it('adds a column with a sort', async () => {
      await run(
        'change',
        'TEST',
        'b1',
        '--add-column',
        'PRs',
        '--sort',
        'tag:desc',
        '--sort',
        'modified:desc',
        '--sort-tag-prefix',
        '#pr-',
        '--sort-tag-mode',
        'natural'
      );
      expect(client.changeProject.mock.calls[0][1].column).toEqual({
        name: 'PRs',
        sort: {
          criteria: [
            { key: 'tag', direction: 'desc', tagPrefix: '#pr-', tagMode: 'natural' },
            { key: 'modified', direction: 'desc' },
          ],
        },
      });
    });

    it('updates a column sort alone, and clears it with --clear-sort', async () => {
      await run('change', 'TEST', 'b1', '--update-column', 'c1', '--sort', 'priority');
      expect(client.changeProject.mock.calls[0][1]).toEqual({
        operation: 'updateColumn',
        boardId: 'b1',
        columnId: 'c1',
        updates: { sort: { criteria: [{ key: 'priority', direction: 'asc' }] } },
      });
      resetOptions(boardCommand as never);
      await run('change', 'TEST', 'b1', '--update-column', 'c1', '--clear-sort');
      expect(client.changeProject.mock.calls[1][1].updates).toEqual({ sort: null });
    });

    it('rejects --clear-sort with --sort, sort flags without a column operation, and bad sorts', async () => {
      await expect(
        run('change', 'TEST', 'b1', '--update-column', 'c1', '--clear-sort', '--sort', 'priority')
      ).rejects.toThrow('process.exit');
      expect(err.mock.calls.flat().join(' ')).toContain('--clear-sort');
      resetOptions(boardCommand as never);
      await expect(
        run('change', 'TEST', 'b1', '--name', 'X', '--sort', 'priority')
      ).rejects.toThrow('process.exit');
      resetOptions(boardCommand as never);
      await expect(
        run('change', 'TEST', 'b1', '--update-column', 'c1', '--sort', 'colour')
      ).rejects.toThrow('process.exit');
      expect(client.changeProject).not.toHaveBeenCalled();
    });

    it('removes a column', async () => {
      await run('change', 'TEST', 'b1', '--remove-column', 'c1');
      expect(client.changeProject).toHaveBeenCalledWith('TEST', {
        operation: 'removeColumn',
        boardId: 'b1',
        columnId: 'c1',
      });
    });

    it('replaces columns and type from --columns-file with --type', async () => {
      // A unique dir (not a `Date.now()`-named file in the shared OS tmpdir) avoids a
      // cross-process collision: two CI runs for different worktrees can share the same
      // millisecond timestamp, so one process's cleanup rm() can race the other's read.
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-board-cols2-'));
      const file = path.join(dir, 'cols.json');
      await fs.writeFile(file, JSON.stringify([{ name: 'Only' }]));
      await run('change', 'TEST', 'b1', '--type', 'custom', '--columns-file', file);
      expect(client.changeProject.mock.calls[0][1]).toEqual({
        operation: 'updateBoard',
        boardId: 'b1',
        updates: { boardType: 'custom', columns: [{ name: 'Only' }] },
      });
      await fs.rm(dir, { recursive: true, force: true });
    });

    it.each([
      ['no operation', []],
      ['two column operations', ['--add-column', 'A', '--remove-column', 'c1']],
      ['column op combined with --name', ['--add-column', 'A', '--name', 'X']],
      ['filter flags without a column op', ['--filter-priority', '1']],
      ['update-column with nothing to update', ['--update-column', 'c1']],
    ])('rejects %s', async (_l, args) => {
      await expect(run('change', 'TEST', 'b1', ...args)).rejects.toThrow('process.exit');
      expect(client.changeProject).not.toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    it('removes a board', async () => {
      client.changeProject.mockResolvedValue({ success: true });
      await run('delete', 'TEST', 'b1');
      expect(client.changeProject).toHaveBeenCalledWith('TEST', {
        operation: 'removeBoard',
        boardId: 'b1',
      });
    });
  });

  describe('--json-format', () => {
    it.each([
      ['list', BOARD_LIST_FORMAT],
      ['show', BOARD_SHOW_FORMAT],
      ['create', BOARD_CREATE_FORMAT],
      ['change', BOARD_CHANGE_FORMAT],
      ['delete', PROJECT_CHANGE_FORMAT],
    ])('%s prints its schema without needing arguments or a server', async (sub, text) => {
      await run(sub, '--json-format');
      expect(out).toHaveBeenCalledWith(text);
      expect(utils.getClient).not.toHaveBeenCalled();
    });
  });

  describe('--json-schema', () => {
    it.each(['list', 'show', 'create', 'duplicate', 'change', 'delete'])(
      '%s emits a valid JSON Schema without needing arguments or a server',
      async (sub) => {
        await run(sub, '--json-schema');
        expect(utils.getClient).not.toHaveBeenCalled();
        const schema = JSON.parse(out.mock.calls[0]![0] as string);
        expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      }
    );

    it('list schema describes an array of boards', async () => {
      await run('list', '--json-schema');
      const schema = JSON.parse(out.mock.calls[0]![0] as string);
      expect(schema.items.additionalProperties).toBe(false);
      expect(schema.items.properties).toHaveProperty('columns');
    });

    it('show schema describes a single board', async () => {
      await run('show', '--json-schema');
      const schema = JSON.parse(out.mock.calls[0]![0] as string);
      expect(schema.additionalProperties).toBe(false);
      expect(schema.properties).toHaveProperty('boardType');
    });

    it.each(['create', 'duplicate', 'change', 'delete'])(
      '%s schema describes one ProjectChangeResponse document',
      async (sub) => {
        await run(sub, '--json-schema');
        const schema = JSON.parse(out.mock.calls[0]![0] as string);
        expect(schema.additionalProperties).toBe(false);
        expect(schema.properties).toHaveProperty('success');
        expect(schema.properties).toHaveProperty('board');
      }
    );
  });

  it('surfaces server errors and exits non-zero', async () => {
    client.changeProject.mockRejectedValue(new Error('Board not found: zzz'));
    await expect(run('delete', 'TEST', 'zzz')).rejects.toThrow('process.exit');
    expect(err.mock.calls.flat().join(' ')).toContain('Board not found');
  });
});
