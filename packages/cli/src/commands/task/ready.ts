import { Command } from 'commander';
import { getConfigOrFail, getClient, getProjectSlug, groupBy } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { TaskListResponseSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

interface ReadyTaskOptions {
  project?: string;
  priority?: number;
  limit?: number;
  json?: boolean;
  jsonSchema?: boolean;
}

export const readyCommand = jsonSchemaOption(new Command('ready'))
  .description('List tasks ready to work on (not terminal, no blockers)')
  .option('--project <slug>', 'Project slug prefix')
  .option('--priority <n>', 'Filter by minimum priority (1-5)', parseInt)
  .option('--limit <n>', 'Limit number of results', parseInt)
  .option('--json', 'Output as JSON')
  .action(async (options: ReadyTaskOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(TaskListResponseSchema);
      return;
    }
    const { config } = getConfigOrFail();
    const projectSlug = getProjectSlug(config, options.project);
    const client = await getClient(config);

    try {
      const tasks = await client.getReadyTasks({
        projectSlugPrefix: projectSlug,
        priority: options.priority,
        limit: options.limit,
      });

      if (options.json) {
        printJson(TaskListResponseSchema, tasks);
        return;
      }

      if (tasks.length === 0) {
        console.log(chalk.dim('No tasks are ready to work on.'));
        console.log(chalk.dim('All tasks are either completed or blocked.'));
        return;
      }

      console.log(chalk.bold(`\n✓ ${tasks.length} task(s) ready to work on:\n`));

      // Group by priority (highest first)
      const byPriority = groupBy(tasks, (t) => t.priority || 0);
      for (const priority of [1, 2, 3, 4, 5, 0]) {
        const priorityTasks = byPriority[priority] || [];
        if (priorityTasks.length === 0) continue;

        const priorityLabel =
          priority > 0 ? chalk.bold(`Priority ${priority}:`) : chalk.dim('No priority:');
        console.log(priorityLabel);
        for (const task of priorityTasks) {
          const stateLabel = task.stateName ? chalk.gray(` [${task.stateName}]`) : '';
          console.log(`  ${chalk.cyan(task.slug.full)} - ${task.title}${stateLabel}`);
        }
        console.log();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to get ready tasks:'), message);
      process.exit(1);
    }
  });
