import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import type { ListTaskOptions } from '../../types.js';
import chalk from 'chalk';

export const listCommand = new Command('list')
  .description('List tasks')
  .option('--state <state>', 'Filter by state name')
  .option('--priority <n>', 'Filter by priority (1-5)', parseInt)
  .option('--limit <n>', 'Limit number of results', parseInt)
  .option('--json', 'Output as JSON')
  .action(async (options: ListTaskOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const tasks = await client.listTasks({
        projectSlugPrefix: config.projectSlugPrefix,
        state: options.state,
        priority: options.priority,
        limit: options.limit || 50,
      });

      if (options.json) {
        console.log(JSON.stringify(tasks, null, 2));
        return;
      }

      if (tasks.length === 0) {
        console.log(chalk.yellow('No tasks found.'));
        return;
      }

      console.log(chalk.bold(`\nTasks (${tasks.length}):\n`));

      for (const task of tasks) {
        const slug = chalk.cyan(task.slug.short);
        const title = task.title;
        const state = task.stateName || 'Unknown';
        const priority = task.priority ? `P${task.priority}` : '';

        console.log(`  ${slug}  ${title}`);
        console.log(`    State: ${state}${priority ? `, Priority: ${priority}` : ''}`);
        console.log('');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to list tasks:'), message);
      process.exit(1);
    }
  });
