import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import readline from 'readline';

interface ArchiveProjectOptions {
  force?: boolean;
}

async function confirmArchive(projectName: string): Promise<boolean> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(
      chalk.yellow(`Archive project "${projectName}"? This hides it from all views. (y/N) `),
      (answer) => {
        rl.close();
        resolve(answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes');
      }
    );
  });
}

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

export function createArchiveCommand() {
  return new Command('archive')
    .description('Archive a project (soft delete — reversible with restore)')
    .argument('<slug-prefix>', 'Project slug prefix (e.g., NB)')
    .option('--force', 'Skip confirmation prompt (required when stdin is not a TTY)')
    .action(async (slugPrefix: string, options: ArchiveProjectOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        if (!options.force) {
          if (!process.stdin.isTTY) {
            console.error(
              chalk.red('Error:'),
              'stdin is not a TTY. Use --force to archive without a prompt.'
            );
            process.exit(1);
          }

          const confirmed = await confirmArchive(slugPrefix);
          if (!confirmed) {
            console.log(chalk.yellow('Archive cancelled.'));
            return;
          }
        }

        const project = await client.archiveProject(slugPrefix);

        console.log(chalk.green(`✓ Project ${slugPrefix} archived`));
        printProject(project);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to archive project:'), message);
        process.exit(1);
      }
    });
}

export const archiveCommand = createArchiveCommand();
