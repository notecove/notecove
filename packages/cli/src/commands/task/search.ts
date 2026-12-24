import { Command } from 'commander';
import { getConfigOrFail, getClient, getProjectSlug } from '../../utils/index.js';
import type { ListTaskOptions } from '../../types.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { TaskListResponseSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

export const searchCommand = jsonSchemaOption(new Command('search'))
  .description('Search tasks by text query')
  .argument('<query>', 'Search query (searches title, slug, and content)')
  .option('--project <slug>', 'Project slug prefix')
  .option('--state <name>', 'Filter by state')
  .option('--priority <n>', 'Filter by priority (1-5)', parseInt)
  .option('--limit <n>', 'Limit number of results', parseInt)
  .option('--json', 'Output as JSON')
  .action(async (query: string, options: ListTaskOptions & { jsonSchema?: boolean }) => {
    if (options.jsonSchema) {
      printJsonSchema(TaskListResponseSchema);
      return;
    }
    const { config } = getConfigOrFail();
    const projectSlug = getProjectSlug(config, options.project);
    const client = await getClient(config);

    try {
      const tasks = await client.searchTasks(query, {
        projectSlugPrefix: projectSlug,
        state: options.state,
        priority: options.priority,
        limit: options.limit,
      });

      if (options.json) {
        printJson(TaskListResponseSchema, tasks);
        return;
      }

      if (tasks.length === 0) {
        console.log(chalk.yellow('No tasks found'));
        return;
      }

      console.log(chalk.bold(`\nFound ${tasks.length} task(s):\n`));

      for (const task of tasks) {
        console.log(chalk.cyan(task.slug.full) + chalk.gray(' • ') + task.title);
        if (task.stateName) {
          console.log(`  State: ${task.stateName}`);
        }
        if (task.priority) {
          console.log(`  Priority: ${task.priority}`);
        }
        console.log();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Search failed:'), message);
      process.exit(1);
    }
  });
