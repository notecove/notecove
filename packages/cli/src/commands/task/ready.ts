import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface ReadyTaskOptions {
  priority?: number;
  limit?: number;
  json?: boolean;
}

export const readyCommand = new Command('ready')
  .description('List tasks ready to work on (not terminal, no blockers)')
  .option('--priority <n>', 'Filter by priority (1-5)', parseInt)
  .option('--limit <n>', 'Limit number of results', parseInt)
  .option('--json', 'Output as JSON')
  .action(async (options: ReadyTaskOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const tasks = await client.getReadyTasks({
        projectSlugPrefix: config.projectSlugPrefix,
        priority: options.priority,
        limit: options.limit,
      });

      if (options.json) {
        console.log(JSON.stringify(tasks, null, 2));
        return;
      }

      if (tasks.length === 0) {
        console.log(chalk.yellow('No ready tasks found'));
        return;
      }

      console.log(chalk.bold.green(`\n✓ ${tasks.length} task(s) ready to work on:\n`));

      for (const task of tasks) {
        const priorityStr = task.priority ? ` [P${task.priority}]` : '';
        console.log(
          chalk.cyan(task.slug.short) + chalk.gray(priorityStr) + chalk.gray(' • ') + task.title
        );
        if (task.stateName) {
          console.log(`  State: ${task.stateName}`);
        }
        console.log();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to get ready tasks:'), message);
      process.exit(1);
    }
  });
