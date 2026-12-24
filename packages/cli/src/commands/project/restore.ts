import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

function printProject(project: {
  name: string;
  slugPrefix: string;
  activeTaskCount: number;
  taskCount: number;
  deleted: boolean;
  created: number;
  modified: number;
}) {
  console.log();
  console.log(chalk.bold(project.name));
  console.log(chalk.cyan(project.slugPrefix));
  console.log(
    chalk.dim('Status: ') + (project.deleted ? chalk.yellow('archived') : chalk.green('active'))
  );
  console.log();
  console.log(chalk.bold('Task Statistics:'));
  console.log(`  Active: ${chalk.green(project.activeTaskCount)}`);
  console.log(`  Total: ${chalk.gray(project.taskCount)}`);
  console.log();
  console.log(chalk.bold('Metadata:'));
  console.log(`  Created: ${new Date(project.created).toLocaleString()}`);
  console.log(`  Modified: ${new Date(project.modified).toLocaleString()}`);
  console.log();
}

export function createRestoreCommand() {
  return new Command('restore')
    .description('Restore an archived project')
    .argument('<slug-prefix>', 'Project slug prefix (e.g., NB)')
    .action(async (slugPrefix: string) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const project = await client.restoreProject(slugPrefix);

        console.log(chalk.green(`✓ Project ${slugPrefix} restored`));
        printProject(project);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to restore project:'), message);
        process.exit(1);
      }
    });
}

export const restoreCommand = createRestoreCommand();
