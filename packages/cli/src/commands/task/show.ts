import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import type { ShowTaskOptions } from '../../types.js';
import chalk from 'chalk';

export const showCommand = new Command('show')
  .description('Show task details')
  .argument('<taskId>', 'Task ID or slug')
  .option('--json', 'Output as JSON')
  .action(async (taskId: string, options: ShowTaskOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const task = await client.getTask(taskId);

      if (options.json) {
        console.log(JSON.stringify(task, null, 2));
        return;
      }

      console.log(chalk.bold(`\n${task.title}\n`));
      console.log(chalk.dim(`Slug: ${task.slug.full}`));
      console.log('');
      console.log(`State:    ${task.stateName || 'Unknown'}`);
      if (task.priority) {
        console.log(`Priority: P${task.priority}`);
      }
      if (task.typeName) {
        console.log(`Type:     ${task.typeName}`);
      }
      console.log(`Project:  ${task.projectName || 'Unknown'}`);
      console.log('');
      console.log(`Created:  ${new Date(task.created).toLocaleString()}`);
      console.log(`Modified: ${new Date(task.modified).toLocaleString()}`);

      if (task.description) {
        console.log('');
        console.log(chalk.bold('Description:'));
        console.log(task.description);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to get task:'), message);
      process.exit(1);
    }
  });
