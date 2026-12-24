import { Command } from 'commander';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
  coloredDot,
  priorityBars,
} from '../../utils/index.js';
import type { ListTaskOptions } from '../../types.js';
import { TASK_LIST_FORMAT } from '../../utils/json-format.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { TaskListResponseSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

// Helper to collect multiple values
function collect(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

export const listCommand = jsonSchemaOption(new Command('list'))
  .description('List tasks (default limit: 50; use --limit / --offset to paginate)')
  .option('--project <slug>', 'Filter by project slug prefix')
  .option('--state <state>', 'Filter by state name')
  .option('--priority <n>', 'Filter by priority (1-5)', parseInt)
  .option('--type <type>', 'Filter by type ID')
  .option('--folder <id>', 'Filter by folder ID')
  .option('--parent <slug>', 'Filter by parent task slug')
  .option('--limit <n>', 'Limit number of results', (val) => parseInt(val, 10), 50)
  .option(
    '--offset <n>',
    'Number of records to skip (for pagination; e.g. --offset 50 --limit 50 gets records 51-100)',
    (val) => parseInt(val, 10),
    0
  )
  .option('--assignee <id>', 'Filter by assignee (can use multiple times)', collect, [])
  .option('--unassigned', 'Filter to unassigned tasks only')
  .option('--json', 'Output as JSON')
  .option('--json-format', 'Describe the --json output schema and exit')
  .action(async (options: ListTaskOptions & { jsonFormat?: boolean; jsonSchema?: boolean }) => {
    if (options.jsonFormat) {
      console.log(TASK_LIST_FORMAT);
      return;
    }
    if (options.jsonSchema) {
      printJsonSchema(TaskListResponseSchema);
      return;
    }
    const { config } = getConfigOrFail();
    const client = await getClient(config);
    const projectSlug = getProjectSlug(config, options.project);

    try {
      let parentTaskId: string | undefined;
      if (options.parent) {
        parentTaskId = await resolveSlugOrExit(client, options.parent, projectSlug);
      }

      const filter: Parameters<typeof client.listTasks>[0] = {
        projectSlugPrefix: projectSlug,
        state: options.state,
        priority: options.priority,
        type: options.type,
        folder: options.folder,
        parentTaskId,
        limit: options.limit,
        offset: options.offset,
      };

      if (options.unassigned) {
        filter.unassigned = true;
      } else if (options.assignee && options.assignee.length > 0) {
        filter.assigneeIds = options.assignee;
      }

      const tasks = await client.listTasks(filter);

      if (options.json) {
        printJson(TaskListResponseSchema, tasks);
        return;
      }

      if (tasks.length === 0) {
        console.log(chalk.yellow('No tasks found.'));
        return;
      }

      console.log(chalk.bold(`\nTasks (${tasks.length}):\n`));

      for (const task of tasks) {
        const stateIndicator = coloredDot(task.stateColor);
        const blockedIndicator =
          task.blockerCount && task.blockerCount > 0 ? chalk.yellow(' ⚠') : '';
        const priorityDisplay = priorityBars(task.priority);
        const slug = chalk.cyan(task.slug.full);

        console.log(
          `${stateIndicator} ${slug} ${priorityDisplay} ${task.title}${blockedIndicator}`
        );
      }
      console.log();

      if (tasks.length >= (options.limit ?? 50)) {
        const nextOffset = (options.offset ?? 0) + tasks.length;
        console.log(
          chalk.yellow(
            `⚠  Showing ${tasks.length} results (limit reached). Use --offset ${nextOffset} --limit ${options.limit ?? 50} to get the next page, or increase --limit.`
          )
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to list tasks:'), message);
      process.exit(1);
    }
  });
