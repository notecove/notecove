import { Command } from 'commander';
import chalk from 'chalk';
import { promises as fs } from 'fs';
import { getConfigOrFail, getClient } from '../../../utils/index.js';
import type { BoardResponse, ProjectChangeResponse } from '../../../types.js';
import {
  BOARD_LIST_FORMAT,
  BOARD_SHOW_FORMAT,
  BOARD_CREATE_FORMAT,
  BOARD_DUPLICATE_FORMAT,
  BOARD_CHANGE_FORMAT,
  PROJECT_CHANGE_FORMAT,
} from '../../../utils/json-format.js';
import {
  BoardResponseSchema,
  BoardListResponseSchema,
  ProjectChangeResponseSchema,
} from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../../utils/json-schema-runtime.js';
import {
  buildFilterFromFlags,
  hasFilterFlags,
  summarizeFilter,
  type FilterFlagOptions,
} from './filter-flags.js';
import {
  buildSortFromFlags,
  hasSortFlags,
  summarizeSort,
  type SortFlagOptions,
} from './sort-flags.js';

function fail(message: string): never {
  console.error(chalk.red(message));
  process.exit(1);
}

/** Positional args are optional in the parser so `--json-format` works bare; enforced here. */
function need(name: string, value: string | undefined): string {
  if (value === undefined) fail(`error: missing required argument '${name}'`);
  return value;
}

const JSON_FORMAT_DESC = 'Describe the --json output (and input file) schema and exit';

function addFilterOptions(cmd: Command): Command {
  return cmd
    .option('--filter-state <ids>', 'Column filter: task state ids (comma-separated)')
    .option('--filter-type <ids>', 'Column filter: task type ids (comma-separated; __no_type__)')
    .option('--filter-tag <tags>', 'Column filter: hashtags the task must have (comma-separated)')
    .option('--filter-priority <list>', 'Column filter: priorities 1-5 (comma-separated)')
    .option(
      '--filter-blocker <list>',
      'Column filter: none, all-completed, has-uncompleted (comma-separated)'
    )
    .option('--filter-terminal', 'Column filter: only tasks in a terminal state')
    .option('--no-filter-terminal', 'Column filter: only tasks NOT in a terminal state')
    .option(
      '--filter-depth <list>',
      'Column filter: root, leaf, parent, has-parent, has-grandchildren, has-great-grandchildren'
    )
    .option(
      '--filter-created-within-days <n>',
      'Column filter: task created within the last n days (rolling window)'
    )
    .option(
      '--filter-modified-within-days <n>',
      'Column filter: task modified within the last n days (rolling window)'
    )
    .option('--filter-json <json>', 'Column filter as raw JSON (merged; flags win per key)');
}

async function readJsonArray(file: string, flag: string): Promise<unknown[]> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (err) {
    fail(
      `${flag}: cannot read JSON from ${file}: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  if (!Array.isArray(parsed)) fail(`${flag}: ${file} must contain a JSON array of columns`);
  return parsed as unknown[];
}

function printWarnings(result: ProjectChangeResponse): void {
  for (const w of result.warnings ?? []) console.error(chalk.yellow(`warning: ${w}`));
}

function printBoard(board: BoardResponse): void {
  console.log(`${chalk.bold(board.name)}  ${chalk.dim(board.id)}  [${board.boardType}]`);
  for (const col of [...board.columns].sort((a, b) => a.order - b.order)) {
    const detail =
      board.boardType === 'state-based'
        ? `state ${col.stateId ?? '?'}`
        : `filter: ${summarizeFilter(col.filter)}`;
    const color = col.color ? chalk.dim(` ${col.color}`) : '';
    const sorted = col.sort ? chalk.dim(`  sort: ${summarizeSort(col.sort)}`) : '';
    console.log(`  ${chalk.dim(col.id)}  ${col.name}${color}  ${chalk.dim(detail)}${sorted}`);
  }
}

async function withClient<T>(
  failure: string,
  fn: (client: Awaited<ReturnType<typeof getClient>>) => Promise<T>
): Promise<T> {
  const { config } = getConfigOrFail();
  const client = await getClient(config);
  try {
    return await fn(client);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(chalk.red(`${failure}:`), message);
    return process.exit(1);
  }
}

const listCommand = jsonSchemaOption(new Command('list'))
  .description('List the boards of a project')
  .argument('[slug-prefix]', 'Project slug prefix (e.g., PLAI)')
  .option('--json', 'Output as JSON')
  .option('--json-format', JSON_FORMAT_DESC)
  .action(
    async (
      slugPrefix: string | undefined,
      options: { json?: boolean; jsonFormat?: boolean; jsonSchema?: boolean }
    ) => {
      if (options.jsonFormat) {
        console.log(BOARD_LIST_FORMAT);
        return;
      }
      if (options.jsonSchema) {
        printJsonSchema(BoardListResponseSchema);
        return;
      }
      const slug = need('slug-prefix', slugPrefix);
      await withClient('Failed to list boards', async (client) => {
        const boards = (await client.getProject(slug)).boards ?? [];
        if (options.json) {
          printJson(BoardListResponseSchema, boards);
          return;
        }
        if (boards.length === 0) {
          console.log('No boards');
          return;
        }
        for (const b of boards) {
          console.log(
            `${chalk.dim(b.id)}  ${b.name}  [${b.boardType}]  ${chalk.dim(`${b.columns.length} columns`)}`
          );
        }
      });
    }
  );

const showCommand = jsonSchemaOption(new Command('show'))
  .description('Show a board and its columns')
  .argument('[slug-prefix]', 'Project slug prefix')
  .argument('[board-id]', 'Board id (see "project board list")')
  .option('--json', 'Output as JSON')
  .option('--json-format', JSON_FORMAT_DESC)
  .action(
    async (
      slugPrefix: string | undefined,
      boardId: string | undefined,
      options: { json?: boolean; jsonFormat?: boolean; jsonSchema?: boolean }
    ) => {
      if (options.jsonFormat) {
        console.log(BOARD_SHOW_FORMAT);
        return;
      }
      if (options.jsonSchema) {
        printJsonSchema(BoardResponseSchema);
        return;
      }
      const slug = need('slug-prefix', slugPrefix);
      const id = need('board-id', boardId);
      await withClient('Failed to show board', async (client) => {
        const board = ((await client.getProject(slug)).boards ?? []).find((b) => b.id === id);
        if (!board) fail(`Board not found: ${id}`);
        if (options.json) {
          printJson(BoardResponseSchema, board);
          return;
        }
        printBoard(board);
      });
    }
  );

const createCommand = jsonSchemaOption(new Command('create'))
  .description('Create a board (ids are generated by the app)')
  .argument('[slug-prefix]', 'Project slug prefix')
  .option('--name <name>', 'Board name (required)')
  .option('--type <type>', 'state-based (default; one column per state) or custom')
  .option(
    '--columns-file <file>',
    'JSON array of columns, e.g. [{"name":"Urgent","filter":{"priorities":[1,2]}}]'
  )
  .option('--json', 'Output as JSON')
  .option('--json-format', JSON_FORMAT_DESC)
  .action(
    async (
      slugPrefix: string | undefined,
      options: {
        name?: string;
        type?: string;
        columnsFile?: string;
        json?: boolean;
        jsonFormat?: boolean;
        jsonSchema?: boolean;
      }
    ) => {
      if (options.jsonFormat) {
        console.log(BOARD_CREATE_FORMAT);
        return;
      }
      if (options.jsonSchema) {
        printJsonSchema(ProjectChangeResponseSchema);
        return;
      }
      const slug = need('slug-prefix', slugPrefix);
      if (options.name === undefined) fail("error: required option '--name <name>' not specified");
      const boardType = options.type ?? 'state-based';
      if (boardType !== 'state-based' && boardType !== 'custom') {
        fail(`--type must be "state-based" or "custom" (got: ${boardType})`);
      }
      const columns = options.columnsFile
        ? await readJsonArray(options.columnsFile, '--columns-file')
        : undefined;
      await withClient('Failed to create board', async (client) => {
        const result = await client.changeProject(slug, {
          operation: 'addBoard',
          board: {
            name: options.name,
            boardType,
            ...(columns ? { columns } : {}),
          },
        });
        if (options.json) {
          printJson(ProjectChangeResponseSchema, result);
          printWarnings(result);
          return;
        }
        console.log(chalk.green(`✓ Board created`));
        if (result.board) printBoard(result.board);
        printWarnings(result);
      });
    }
  );

const duplicateCommand = jsonSchemaOption(new Command('duplicate'))
  .description('Duplicate a board within the same project (fresh ids; "Copy of {name}" by default)')
  .argument('[slug-prefix]', 'Project slug prefix')
  .argument('[board-id]', 'Board id to duplicate (see "project board list")')
  .option('--name <name>', 'Name for the new board (default: "Copy of {source name}")')
  .option('--json', 'Output as JSON')
  .option('--json-format', JSON_FORMAT_DESC)
  .action(
    async (
      slugArg: string | undefined,
      boardArg: string | undefined,
      options: { name?: string; json?: boolean; jsonFormat?: boolean; jsonSchema?: boolean }
    ) => {
      if (options.jsonFormat) {
        console.log(BOARD_DUPLICATE_FORMAT);
        return;
      }
      if (options.jsonSchema) {
        printJsonSchema(ProjectChangeResponseSchema);
        return;
      }
      const slugPrefix = need('slug-prefix', slugArg);
      const boardId = need('board-id', boardArg);
      await withClient('Failed to duplicate board', async (client) => {
        const result = await client.changeProject(slugPrefix, {
          operation: 'duplicateBoard',
          boardId,
          ...(options.name !== undefined ? { name: options.name } : {}),
        });
        if (options.json) {
          printJson(ProjectChangeResponseSchema, result);
          printWarnings(result);
          return;
        }
        console.log(chalk.green(`✓ Board duplicated`));
        if (result.board) printBoard(result.board);
        printWarnings(result);
      });
    }
  );

interface ChangeOptions extends FilterFlagOptions, SortFlagOptions {
  clearSort?: boolean;
  name?: string;
  type?: string;
  columnsFile?: string;
  addColumn?: string;
  updateColumn?: string;
  removeColumn?: string;
  columnName?: string;
  color?: string;
  stateId?: string;
  order?: number;
  clearFilter?: boolean;
  json?: boolean;
  jsonFormat?: boolean;
  jsonSchema?: boolean;
}

const changeCommand = addFilterOptions(
  jsonSchemaOption(new Command('change'))
    .description('Change a board, or add/update/remove one of its columns')
    .argument('[slug-prefix]', 'Project slug prefix')
    .argument('[board-id]', 'Board id (see "project board list")')
    .option('--name <name>', 'Rename the board')
    .option('--type <type>', 'Change board type (requires --columns-file)')
    .option('--columns-file <file>', 'Replace ALL columns with this JSON array')
    .option('--add-column <name>', 'Add a column')
    .option('--update-column <column-id>', 'Update a column')
    .option('--remove-column <column-id>', 'Remove a column')
    .option('--column-name <name>', 'New column name (with --update-column)')
    .option('--color <color>', 'Column color (e.g., #8B5CF6)')
    .option('--state-id <id>', 'State shown by the column (state-based boards, with --add-column)')
    .option('--order <n>', 'Column display order (integer)', (v) => parseInt(v, 10))
    .option('--clear-filter', 'Remove the filter of the column (with --update-column)')
    .option(
      '--sort <key[:asc|desc]>',
      'Column sort: priority, created, modified, type or tag; repeat for a second key (max 2)',
      (value: string, previous: string[] = []) => [...previous, value]
    )
    .option('--sort-tag-prefix <prefix>', 'Tag prefix for --sort tag (with or without #)')
    .option('--sort-tag-mode <mode>', 'Tag sort mode: numeric (default), natural or lexical')
    .option('--clear-sort', 'Remove the sort of the column (manual order again)')
    .option('--json', 'Output as JSON')
    .option('--json-format', JSON_FORMAT_DESC)
).action(
  async (slugArg: string | undefined, boardArg: string | undefined, options: ChangeOptions) => {
    if (options.jsonFormat) {
      console.log(BOARD_CHANGE_FORMAT);
      return;
    }
    if (options.jsonSchema) {
      printJsonSchema(ProjectChangeResponseSchema);
      return;
    }
    const slugPrefix = need('slug-prefix', slugArg);
    const boardId = need('board-id', boardArg);
    const columnOps = [options.addColumn, options.updateColumn, options.removeColumn].filter(
      (v) => v !== undefined
    );
    const boardLevel =
      options.name !== undefined || options.type !== undefined || options.columnsFile !== undefined;
    const columnDetails =
      hasFilterFlags(options) ||
      hasSortFlags(options) ||
      options.clearSort ||
      options.clearFilter ||
      options.columnName !== undefined ||
      options.color !== undefined ||
      options.stateId !== undefined ||
      options.order !== undefined;

    if (columnOps.length > 1) {
      fail('Use only one of --add-column, --update-column, --remove-column');
    }
    if (columnOps.length === 1 && boardLevel) {
      fail('Column operations cannot be combined with --name, --type or --columns-file');
    }
    if (columnOps.length === 0 && !boardLevel) {
      fail(
        columnDetails
          ? 'Filter/column flags need --add-column or --update-column'
          : 'Specify what to change: --name, --type with --columns-file, --columns-file, --add-column, --update-column or --remove-column'
      );
    }
    if (options.type !== undefined && options.columnsFile === undefined) {
      fail('--type requires --columns-file (the columns must be replaced when the type changes)');
    }
    if (options.removeColumn !== undefined && columnDetails) {
      fail('--remove-column takes no other column flags');
    }

    let filter: Record<string, unknown> | undefined;
    try {
      filter = buildFilterFromFlags(options);
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
    }

    let sort: { criteria: unknown[] } | undefined;
    try {
      sort = buildSortFromFlags(options);
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
    }
    if (options.clearSort && sort) fail('--clear-sort cannot be combined with --sort flags');
    if (options.clearSort && options.addColumn !== undefined) {
      fail('--clear-sort only applies to --update-column');
    }

    let body: Record<string, unknown>;
    if (options.addColumn !== undefined) {
      body = {
        operation: 'addColumn',
        boardId,
        column: {
          name: options.addColumn,
          ...(options.color !== undefined ? { color: options.color } : {}),
          ...(options.stateId !== undefined ? { stateId: options.stateId } : {}),
          ...(options.order !== undefined ? { order: options.order } : {}),
          ...(filter ? { filter } : {}),
          ...(sort ? { sort } : {}),
        },
      };
    } else if (options.updateColumn !== undefined) {
      if (options.clearFilter && filter)
        fail('--clear-filter cannot be combined with filter flags');
      const updates: Record<string, unknown> = {};
      if (options.columnName !== undefined) updates['name'] = options.columnName;
      if (options.color !== undefined) updates['color'] = options.color;
      if (options.order !== undefined) updates['order'] = options.order;
      if (filter) updates['filter'] = filter;
      if (options.clearFilter) updates['filter'] = null;
      if (sort) updates['sort'] = sort;
      if (options.clearSort) updates['sort'] = null;
      if (Object.keys(updates).length === 0) {
        fail(
          '--update-column requires at least one of: --column-name, --color, --order, --clear-filter, filter flags, --sort, --clear-sort'
        );
      }
      body = { operation: 'updateColumn', boardId, columnId: options.updateColumn, updates };
    } else if (options.removeColumn !== undefined) {
      body = { operation: 'removeColumn', boardId, columnId: options.removeColumn };
    } else {
      if (columnDetails) fail('Filter/column flags need --add-column or --update-column');
      const updates: Record<string, unknown> = {};
      if (options.name !== undefined) updates['name'] = options.name;
      if (options.type !== undefined) updates['boardType'] = options.type;
      if (options.columnsFile !== undefined) {
        updates['columns'] = await readJsonArray(options.columnsFile, '--columns-file');
      }
      body = { operation: 'updateBoard', boardId, updates };
    }

    await withClient('Failed to change board', async (client) => {
      const result = await client.changeProject(slugPrefix, body);
      if (options.json) {
        printJson(ProjectChangeResponseSchema, result);
        printWarnings(result);
        return;
      }
      console.log(chalk.green(`✓ Board ${boardId} updated`));
      if (result.board) printBoard(result.board);
      printWarnings(result);
    });
  }
);

const deleteCommand = jsonSchemaOption(new Command('delete'))
  .description('Delete a board')
  .argument('[slug-prefix]', 'Project slug prefix')
  .argument('[board-id]', 'Board id (see "project board list")')
  .option('--json', 'Output as JSON')
  .option('--json-format', JSON_FORMAT_DESC)
  .action(
    async (
      slugArg: string | undefined,
      boardArg: string | undefined,
      options: { json?: boolean; jsonFormat?: boolean; jsonSchema?: boolean }
    ) => {
      if (options.jsonFormat) {
        console.log(PROJECT_CHANGE_FORMAT);
        return;
      }
      if (options.jsonSchema) {
        printJsonSchema(ProjectChangeResponseSchema);
        return;
      }
      const slugPrefix = need('slug-prefix', slugArg);
      const boardId = need('board-id', boardArg);
      await withClient('Failed to delete board', async (client) => {
        const result = await client.changeProject(slugPrefix, {
          operation: 'removeBoard',
          boardId,
        });
        if (options.json) {
          printJson(ProjectChangeResponseSchema, result);
          return;
        }
        console.log(chalk.green(`✓ Board ${boardId} deleted`));
      });
    }
  );

export const boardCommand = new Command('board')
  .description('Configure project boards (state-based and custom)')
  .addCommand(listCommand)
  .addCommand(showCommand)
  .addCommand(createCommand)
  .addCommand(duplicateCommand)
  .addCommand(changeCommand)
  .addCommand(deleteCommand);
