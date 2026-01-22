import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import type { CreateTaskOptions } from '../../types.js';
import chalk from 'chalk';

export const createCommand = new Command('create')
  .description('Create a new task')
  .argument('<title>', 'Task title')
  .option('--type <type>', 'Task type ID')
  .option('--priority <n>', 'Priority (1-5)', parseInt)
  .option('--folder <id>', 'Folder ID')
  .option('--description <text>', 'Task description')
  .action(async (title: string, options: CreateTaskOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const task = await client.createTask({
        title,
        projectSlugPrefix: config.projectSlugPrefix,
        typeId: options.type,
        priority: options.priority,
        folderId: options.folder,
        description: options.description,
      });

      console.log(chalk.green('✓ Task created'));
      console.log(`  Slug: ${chalk.cyan(task.slug.short)}`);
      console.log(`  Title: ${task.title}`);
      if (task.stateName) {
        console.log(`  State: ${task.stateName}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to create task:'), message);
      process.exit(1);
    }
  });
