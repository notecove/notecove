import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface ShowProjectOptions {
  json?: boolean;
}

export const showCommand = new Command('show')
  .description('Show project details')
  .argument('<slug-prefix>', 'Project slug prefix (e.g., PLAI)')
  .option('--json', 'Output as JSON')
  .action(async (slugPrefix: string, options: ShowProjectOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const project = await client.getProject(slugPrefix);

      if (options.json) {
        console.log(JSON.stringify(project, null, 2));
        return;
      }

      console.log();
      console.log(chalk.bold(project.name));
      console.log(chalk.cyan(project.slugPrefix));
      console.log();

      console.log(chalk.bold('Task Statistics:'));
      console.log(`  Active: ${chalk.green(project.activeTaskCount)}`);
      console.log(`  Total: ${chalk.gray(project.taskCount)}`);
      console.log();

      console.log(chalk.bold('Configuration:'));
      console.log(`  States: ${project.stateCount}`);
      console.log(`  Types: ${project.typeCount}`);
      console.log();

      console.log(chalk.bold('Metadata:'));
      console.log(`  Created: ${new Date(project.created).toLocaleString()}`);
      console.log(`  Modified: ${new Date(project.modified).toLocaleString()}`);
      console.log();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to get project:'), message);
      process.exit(1);
    }
  });
