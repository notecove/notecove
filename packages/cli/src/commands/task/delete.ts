import { Command } from 'commander';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
} from '../../utils/index.js';
import chalk from 'chalk';
import * as readline from 'readline/promises';
import { stdin as input, stdout as output } from 'process';

interface DeleteTaskOptions {
  project?: string;
  force?: boolean;
  yes?: boolean;
}

export const deleteCommand = new Command('delete')
  .description('Delete a task (soft delete)')
  .argument('<slug>', 'Task slug (e.g., ABC-123)')
  .option('--project <slug>', 'Project slug prefix')
  .option('--force', 'Skip confirmation prompt')
  .option('-y, --yes', 'Skip confirmation prompt (alias for --force)')
  .action(async (slug: string, options: DeleteTaskOptions) => {
    const { config } = getConfigOrFail();
    const projectSlug = getProjectSlug(config, options.project, slug);
    const client = await getClient(config);

    try {
      // Resolve slug to task ID
      const taskId = await resolveSlugOrExit(client, slug, projectSlug);

      // Get task to show what we're deleting
      const task = await client.getTask(taskId);

      // Confirmation prompt unless --force or --yes
      if (!options.force && !options.yes) {
        const rl = readline.createInterface({ input, output });
        const answer = await rl.question(
          chalk.yellow(
            `Delete task "${chalk.bold(task.title)}" (${chalk.cyan(task.slug.full)})? [y/N] `
          )
        );
        rl.close();

        if (answer.toLowerCase() !== 'y' && answer.toLowerCase() !== 'yes') {
          console.log('Cancelled.');
          return;
        }
      }

      // Delete the task
      await client.deleteTask(taskId);

      console.log(chalk.green('✓ Task deleted'));
      console.log(`  ${chalk.cyan(task.slug.full)}: ${task.title}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to delete task:'), message);
      process.exit(1);
    }
  });
