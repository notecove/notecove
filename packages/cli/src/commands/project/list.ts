import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface ListProjectsOptions {
  json?: boolean;
}

export const listCommand = new Command('list')
  .description('List all projects')
  .option('--json', 'Output as JSON')
  .action(async (options: ListProjectsOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const projects = await client.listProjects();

      if (options.json) {
        console.log(JSON.stringify(projects, null, 2));
        return;
      }

      if (projects.length === 0) {
        console.log(chalk.yellow('No projects found'));
        return;
      }

      console.log(chalk.bold(`\nProjects (${projects.length}):\n`));

      for (const project of projects) {
        const activeLabel =
          project.activeTaskCount > 0
            ? chalk.green(`${project.activeTaskCount} active`)
            : chalk.gray('0 active');
        const totalLabel = chalk.gray(`${project.taskCount} total`);

        console.log(chalk.cyan(project.slugPrefix) + chalk.gray(' - ') + chalk.bold(project.name));
        console.log(chalk.gray(`  Tasks: ${activeLabel}, ${totalLabel}`));
        console.log(chalk.gray(`  States: ${project.stateCount}, Types: ${project.typeCount}`));
        console.log();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to list projects:'), message);
      process.exit(1);
    }
  });
