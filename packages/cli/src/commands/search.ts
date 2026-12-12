import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../utils/index.js';
import { SEARCH_FORMAT } from '../utils/json-format.js';
import { jsonSchemaOption } from '../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../utils/json-schema-runtime.js';
import { SearchResponseSchema, SearchAdvancedResponseSchema } from '@notecove/shared/schemas';

interface SearchOptions {
  type?: 'all' | 'notes' | 'tasks';
  folder?: string;
  limit?: number;
  offset?: number;
  json?: boolean;
  jsonFormat?: boolean;
  // Advanced flags
  semantic?: boolean;
  createdAfter?: string;
  createdBefore?: string;
  modifiedAfter?: string;
  modifiedBefore?: string;
  tag?: string[];
  excludeTag?: string[];
  combine?: 'and' | 'or';
  terminal?: boolean;
  active?: boolean;
  minPriority?: number;
  maxPriority?: number;
  project?: string[];
  state?: string[];
  taskType?: string[];
  hasParent?: boolean;
  parent?: boolean; // Commander sets this to false when --no-parent is passed
  hasChildren?: boolean;
  children?: boolean; // Commander sets this to false when --no-children is passed
  hasBlockers?: boolean;
  blockers?: boolean; // Commander sets this to false when --no-blockers is passed
  hasUncompletedBlockers?: boolean;
  uncompletedBlockers?: boolean; // Commander sets this to false when --no-uncompleted-blockers is passed
  sort?: string;
  sortDir?: 'asc' | 'desc';
  includeSubfolders?: boolean;
}

/**
 * Returns true if any advanced flag that triggers client.searchAdvanced() is present.
 */
function hasAdvancedFlags(options: SearchOptions): boolean {
  return !!(
    options.semantic ||
    options.createdAfter ||
    options.createdBefore ||
    options.modifiedAfter ||
    options.modifiedBefore ||
    (options.tag && options.tag.length > 0) ||
    (options.excludeTag && options.excludeTag.length > 0) ||
    options.combine ||
    options.terminal ||
    options.active ||
    options.minPriority !== undefined ||
    options.maxPriority !== undefined ||
    (options.project && options.project.length > 0) ||
    (options.state && options.state.length > 0) ||
    (options.taskType && options.taskType.length > 0) ||
    options.hasParent ||
    options.parent === false ||
    options.hasChildren ||
    options.children === false ||
    options.hasBlockers ||
    options.blockers === false ||
    options.hasUncompletedBlockers ||
    options.uncompletedBlockers === false ||
    options.sort ||
    options.includeSubfolders
  );
}

function parseDate(dateStr: string): number {
  return new Date(dateStr).getTime();
}

/**
 * Build a FilterConfig from the advanced search options.
 */
function buildFilterFromOptions(query: string, options: SearchOptions): Record<string, unknown> {
  // Determine item types
  let itemTypes: string[];
  if (options.type === 'notes') {
    itemTypes = ['note'];
  } else if (options.type === 'tasks') {
    itemTypes = ['task'];
  } else {
    itemTypes = ['note', 'task'];
  }

  // Tag filter
  let tagFilter: Record<string, unknown> | null = null;
  const includeTagNames = options.tag && options.tag.length > 0 ? options.tag : null;
  const excludeTagNames =
    options.excludeTag && options.excludeTag.length > 0 ? options.excludeTag : null;
  if (includeTagNames || excludeTagNames) {
    tagFilter = {
      includeTagIds: null,
      excludeTagIds: null,
      includeTagNames,
      excludeTagNames,
    };
  }

  // Task filter
  let task: Record<string, unknown> | undefined;
  const hasTaskFilters =
    options.terminal !== undefined ||
    options.active !== undefined ||
    options.minPriority !== undefined ||
    options.maxPriority !== undefined ||
    (options.project && options.project.length > 0) ||
    (options.state && options.state.length > 0) ||
    (options.taskType && options.taskType.length > 0) ||
    options.hasParent ||
    options.parent === false ||
    options.hasChildren ||
    options.children === false ||
    options.hasBlockers ||
    options.blockers === false ||
    options.hasUncompletedBlockers ||
    options.uncompletedBlockers === false;

  if (hasTaskFilters) {
    let isTerminal: boolean | null = null;
    if (options.terminal) isTerminal = true;
    else if (options.active) isTerminal = false;

    let hasParent: boolean | null = null;
    if (options.hasParent) hasParent = true;
    else if (options.parent === false) hasParent = false;

    let hasChildren: boolean | null = null;
    if (options.hasChildren) hasChildren = true;
    else if (options.children === false) hasChildren = false;

    let hasBlockers: boolean | null = null;
    if (options.hasBlockers) hasBlockers = true;
    else if (options.blockers === false) hasBlockers = false;

    let hasUncompletedBlockers: boolean | null = null;
    if (options.hasUncompletedBlockers) hasUncompletedBlockers = true;
    else if (options.uncompletedBlockers === false) hasUncompletedBlockers = false;

    task = {
      projectIds: null,
      stateIds: null,
      typeIds: null,
      isTerminal,
      minPriority: options.minPriority ?? null,
      maxPriority: options.maxPriority ?? null,
      hasParent,
      hasChildren,
      hasBlockers,
      hasUncompletedBlockers,
    };
  }

  return {
    version: 1,
    itemTypes,
    folderIds: options.folder ? [options.folder] : null,
    includeSubfolders: options.includeSubfolders ?? true,
    tagFilter,
    textSearch: options.semantic ? null : query,
    semanticQuery: options.semantic ? query : null,
    createdAfter: options.createdAfter ? parseDate(options.createdAfter) : null,
    createdBefore: options.createdBefore ? parseDate(options.createdBefore) : null,
    modifiedAfter: options.modifiedAfter ? parseDate(options.modifiedAfter) : null,
    modifiedBefore: options.modifiedBefore ? parseDate(options.modifiedBefore) : null,
    combineMode: options.combine ?? 'and',
    ...(task && { task }),
  };
}

function buildSortFromOptions(options: SearchOptions): Record<string, unknown> {
  return {
    field: options.sort ?? 'modified',
    direction: options.sortDir ?? 'desc',
  };
}

function formatAdvancedResults(
  results: readonly Record<string, unknown>[],
  showScore: boolean
): void {
  for (const result of results) {
    const type = result.type as string | undefined;
    const typeLabel = type === 'task' ? chalk.green('[Task]') : chalk.blue('[Note]');
    const id = typeof result.id === 'string' ? result.id : '';
    const slug =
      type === 'task' &&
      typeof result.slug === 'object' &&
      result.slug !== null &&
      typeof (result.slug as Record<string, unknown>).full === 'string'
        ? (result.slug as Record<string, unknown>).full
        : null;
    const displayId = slug ?? id;
    const title = typeof result.title === 'string' ? result.title : '(untitled)';

    let line = `${typeLabel} ${chalk.cyan(displayId)}  ${chalk.bold(title)}`;
    if (showScore && result.score !== undefined) {
      const score = Number(result.score);
      line += chalk.dim(` (score: ${score.toFixed(3)})`);
    }
    console.log(line);
    console.log('');
  }
}

/**
 * Factory function to create a fresh search command instance.
 * Prevents Commander.js state leakage between tests.
 */
export function createSearchCommand(): Command {
  return (
    jsonSchemaOption(new Command('search'))
      .description('Search notes and tasks (default limit: 50; use --limit / --offset to paginate)')
      .argument('[query]', 'Search query')
      .option('--type <type>', 'Type to search (all|notes|tasks)', 'all')
      .option('--folder <id>', 'Filter by folder ID')
      .option('--limit <n>', 'Limit number of results', (val) => parseInt(val, 10), 50)
      .option(
        '--offset <n>',
        'Number of records to skip (for pagination; e.g. --offset 50 --limit 50 gets records 51-100)',
        (val) => parseInt(val, 10),
        0
      )
      .option('--json', 'Output as JSON')
      .option('--json-format', 'Describe the --json output schema and exit')
      // Advanced search flags
      .option('--semantic', 'Use semantic (vector) search instead of full-text search')
      .option('--created-after <date>', 'Only items created after YYYY-MM-DD')
      .option('--created-before <date>', 'Only items created before YYYY-MM-DD')
      .option('--modified-after <date>', 'Only items modified after YYYY-MM-DD')
      .option('--modified-before <date>', 'Only items modified before YYYY-MM-DD')
      .option(
        '--tag <name>',
        'Include items with this tag (repeatable)',
        (v, acc: string[]) => [...acc, v],
        [] as string[]
      )
      .option(
        '--exclude-tag <name>',
        'Exclude items with this tag (repeatable)',
        (v, acc: string[]) => [...acc, v],
        [] as string[]
      )
      .option('--combine <mode>', 'How to combine filters: and|or (default: and)')
      .option('--terminal', 'Only completed/terminal tasks')
      .option('--active', 'Only active (non-terminal) tasks')
      .option('--min-priority <n>', 'Minimum task priority (1-5)', (v) => parseInt(v, 10))
      .option('--max-priority <n>', 'Maximum task priority (1-5)', (v) => parseInt(v, 10))
      .option(
        '--project <slug>',
        'Filter by project slug (repeatable)',
        (v, acc: string[]) => [...acc, v],
        [] as string[]
      )
      .option(
        '--state <name>',
        'Filter by task state name (repeatable)',
        (v, acc: string[]) => [...acc, v],
        [] as string[]
      )
      .option(
        '--task-type <name>',
        'Filter by task type name (repeatable)',
        (v, acc: string[]) => [...acc, v],
        [] as string[]
      )
      .option('--has-parent', 'Only tasks with a parent task')
      .option('--no-parent', 'Only tasks without a parent task')
      .option('--has-children', 'Only tasks with child tasks')
      .option('--no-children', 'Only tasks without child tasks')
      .option('--has-blockers', 'Only tasks with blockers')
      .option('--no-blockers', 'Only tasks without blockers')
      .option('--has-uncompleted-blockers', 'Only tasks with uncompleted blockers')
      .option('--no-uncompleted-blockers', 'Only tasks without uncompleted blockers')
      .option('--sort <field>', 'Sort field: modified|created|title|state|priority|type|project')
      .option('--sort-dir <dir>', 'Sort direction: asc|desc (default: desc)')
      .option('--include-subfolders', 'Include items in subfolders when --folder is set')
      .action(
        async (query: string | undefined, options: SearchOptions & { jsonSchema?: boolean }) => {
          if (options.jsonFormat) {
            console.log(SEARCH_FORMAT);
            return;
          }
          if (options.jsonSchema) {
            if (hasAdvancedFlags(options)) {
              printJsonSchema(SearchAdvancedResponseSchema);
            } else {
              printJsonSchema(SearchResponseSchema);
            }
            return;
          }
          if (!query) {
            console.error("error: missing required argument 'query'");
            process.exit(1);
          }
          const { config } = getConfigOrFail();
          const client = await getClient(config);

          try {
            if (hasAdvancedFlags(options)) {
              // Advanced search path
              const filter = buildFilterFromOptions(query, options);
              const sort = buildSortFromOptions(options);
              const advancedOptions: {
                limit?: number;
                offset?: number;
                projectSlugs?: string[];
                stateNames?: string[];
                taskTypeNames?: string[];
              } = {};
              if (options.limit !== undefined) advancedOptions.limit = options.limit;
              if (options.offset) advancedOptions.offset = options.offset;
              if (options.project && options.project.length > 0) {
                advancedOptions.projectSlugs = options.project;
              }
              if (options.state && options.state.length > 0) {
                advancedOptions.stateNames = options.state;
              }
              if (options.taskType && options.taskType.length > 0) {
                advancedOptions.taskTypeNames = options.taskType;
              }

              const response = await client.searchAdvanced(filter, sort, advancedOptions);
              const results = response.results;

              if (options.json) {
                printJson(SearchAdvancedResponseSchema, results);
                return;
              }

              if (results.length === 0) {
                console.log(chalk.dim(`No results found for "${query}"`));
                return;
              }

              console.log(chalk.bold(`\nSearch results for "${query}":\n`));
              formatAdvancedResults(results, !!options.semantic);
              console.log(chalk.dim(`\nShowing ${results.length} result(s)`));

              if (results.length >= (options.limit ?? 50)) {
                const nextOffset = (options.offset ?? 0) + results.length;
                console.log(
                  chalk.yellow(
                    `⚠  Showing ${results.length} results (limit reached). Use --offset ${nextOffset} --limit ${options.limit ?? 50} to get the next page, or increase --limit.`
                  )
                );
              }
            } else {
              // Legacy search path (backward compatible)
              const results = await client.search(query, {
                type: options.type,
                folderId: options.folder,
                limit: options.limit,
                offset: options.offset,
              });

              if (options.json) {
                printJson(SearchResponseSchema, results);
                return;
              }

              // Human-readable output
              if (results.length === 0) {
                console.log(chalk.dim(`No results found for "${query}"`));
                return;
              }

              console.log(chalk.bold(`\nSearch results for "${query}":\n`));

              for (const result of results) {
                // Type indicator
                const typeLabel =
                  result.type === 'note' ? chalk.blue('[Note]') : chalk.green('[Task]');

                const displayId =
                  result.type === 'task' ? (result.slug?.full ?? result.id) : result.id;

                console.log(`${typeLabel} ${chalk.cyan(displayId)}  ${chalk.bold(result.title)}`);

                // Snippet (indented, dimmed)
                if (result.snippet) {
                  const snippetLines = result.snippet.split('\n');
                  for (const line of snippetLines) {
                    if (line.trim()) {
                      console.log(chalk.dim(`  ${line.trim()}`));
                    }
                  }
                }

                console.log(''); // Empty line between results
              }

              // Summary
              console.log(chalk.dim(`\nShowing ${results.length} result(s)`));

              if (results.length >= (options.limit ?? 50)) {
                const nextOffset = (options.offset ?? 0) + results.length;
                console.log(
                  chalk.yellow(
                    `⚠  Showing ${results.length} results (limit reached). Use --offset ${nextOffset} --limit ${options.limit ?? 50} to get the next page, or increase --limit.`
                  )
                );
              }
            }
          } catch (error: unknown) {
            console.error(
              chalk.red('Failed to search:'),
              error instanceof Error ? error.message : String(error)
            );
            process.exit(1);
          }
        }
      )
  );
}

export const searchCommand = createSearchCommand();
