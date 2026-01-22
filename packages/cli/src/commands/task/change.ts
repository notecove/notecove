import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface ChangeTaskOptions {
  title?: string;
  state?: string;
  priority?: number;
  type?: string;
}

export const changeCommand = new Command('change')
  .description('Update task properties')
  .argument('<slug>', 'Task slug (e.g., ABC-123)')
  .option('--title <text>', 'New task title')
  .option('--state <name>', 'New state name')
  .option('--priority <n>', 'New priority (1-5)', parseInt)
  .option('--type <name>', 'New type name')
  .action(async (slug: string, options: ChangeTaskOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    // Validate that at least one option is provided
    if (!options.title && !options.state && !options.priority && !options.type) {
      console.error(chalk.red('Error: At least one option must be provided'));
      console.log('Available options: --title, --state, --priority, --type');
      process.exit(1);
    }

    try {
      // Get the task first to find its ID
      const tasks = await client.listTasks({
        projectSlugPrefix: config.projectSlugPrefix,
        limit: 1000,
      });

      const task = tasks.find((t) => t.slug.short === slug || t.slug.full === slug);

      if (!task) {
        console.error(chalk.red(`Task not found: ${slug}`));
        process.exit(1);
      }

      // Build the updates object
      const updates: {
        title?: string;
        stateId?: string;
        priority?: number;
        typeId?: string | null;
      } = {};

      if (options.title) {
        updates.title = options.title;
      }

      if (options.priority !== undefined) {
        if (options.priority < 1 || options.priority > 5) {
          console.error(chalk.red('Priority must be between 1 and 5'));
          process.exit(1);
        }
        updates.priority = options.priority;
      }

      // For state and type, we need to look them up
      // For now, we'll just pass the state name and let the server handle it
      // In a future enhancement, we could fetch available states/types and validate
      if (options.state) {
        // TODO: Look up state by name to get ID
        // For now, assume the user provides state ID
        updates.stateId = options.state;
      }

      if (options.type) {
        // TODO: Look up type by name to get ID
        // For now, assume the user provides type ID
        updates.typeId = options.type;
      }

      // Update the task
      const updatedTask = await client.updateTask(task.id, updates);

      console.log(chalk.green('✓ Task updated'));
      console.log(`  Slug: ${chalk.cyan(updatedTask.slug.short)}`);
      if (options.title) {
        console.log(`  Title: ${updatedTask.title}`);
      }
      if (options.state && updatedTask.stateName) {
        console.log(`  State: ${updatedTask.stateName}`);
      }
      if (options.priority !== undefined) {
        console.log(`  Priority: ${updatedTask.priority || 'None'}`);
      }
      if (options.type && updatedTask.typeName) {
        console.log(`  Type: ${updatedTask.typeName}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to update task:'), message);
      process.exit(1);
    }
  });
