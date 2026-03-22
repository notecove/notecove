import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import { PROJECT_LIST_FORMAT } from '../../utils/json-format.js';

interface ListProjectsOptions {
  json?: boolean;
  jsonFormat?: boolean;
}

export const listCommand = new Command('list')
  .description('List all projects')
  .option('--json', 'Output as JSON')
  .option('--json-format', 'Describe the --json output schema and exit')
  .action(async (options: ListProjectsOptions) => {
    if (options.jsonFormat) {
      console.log(PROJECT_LIST_FORMAT);
      return;
    }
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
        if (project.description) {
          console.log(chalk.gray(`  ${project.description}`));
        }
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
