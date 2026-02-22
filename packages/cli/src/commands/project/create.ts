import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

export const createCommand = new Command('create')
  .description('Create a new project')
  .argument('<name>', 'Project name')
  .requiredOption('--slug <prefix>', 'Slug prefix (lowercase letters, numbers, underscores)')
  .option('--sd <id>', 'Storage directory ID (defaults to first available SD)')
  .option('--description <text>', 'Project description')
  .action(async (name: string, options: { slug: string; sd?: string; description?: string }) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const result = await client.createProject({
        name,
        slugPrefix: options.slug,
        sdId: options.sd,
        description: options.description,
      });

      const project = result as { id: string; slugPrefix: string; name: string };
      console.log(chalk.green(`✓ Project created: ${project.slugPrefix}`));
      console.log(chalk.dim(`  ID: ${project.id}`));
      console.log(chalk.dim(`  Name: ${project.name}`));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to create project:'), message);
      process.exit(1);
    }
  });
