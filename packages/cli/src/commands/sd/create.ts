import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface CreateSdOptions {
  path: string;
  json?: boolean;
}

export function createCreateCommand() {
  return new Command('create')
    .description('Create a new storage directory')
    .argument('<name>', 'Name for the storage directory')
    .requiredOption('--path <path>', 'Path to the storage directory')
    .option('--json', 'Output as JSON')
    .action(async (name: string, options: CreateSdOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const sd = await client.createStorageDir({ name, path: options.path });

        if (options.json) {
          console.log(JSON.stringify(sd, null, 2));
          return;
        }

        console.log(chalk.green(`✓ Storage directory created`));
        console.log(chalk.dim(`ID:   ${sd.id}`));
        console.log(chalk.bold(sd.name));
        console.log(chalk.dim(sd.path));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to create storage directory:'), message);
        process.exit(1);
      }
    });
}

export const createCommand = createCreateCommand();
