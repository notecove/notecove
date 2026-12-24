import { Command } from 'commander';
import chalk from 'chalk';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
} from '../../utils/index.js';

/**
 * Factory function to create a fresh open command instance.
 * Prevents Commander.js state leakage between tests.
 */
export function createOpenCommand(): Command {
  return new Command('open')
    .description('Open task in desktop app')
    .argument('<slug>', 'Task slug (e.g., ABC-123) or ID')
    .option('--project <slug>', 'Project slug prefix')
    .action(async (slug: string, options: { project?: string }) => {
      const { config } = getConfigOrFail();
      const projectSlug = getProjectSlug(config, options.project, slug);
      const client = await getClient(config);

      try {
        const taskId = await resolveSlugOrExit(client, slug, projectSlug);
        await client.openTask(taskId);
        console.log(chalk.green(`✓ Opened task in desktop app`));
      } catch (error: unknown) {
        console.error(
          chalk.red('Failed to open task:'),
          error instanceof Error ? error.message : String(error)
        );
        process.exit(1);
      }
    });
}

export const openCommand = createOpenCommand();
