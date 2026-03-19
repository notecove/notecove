import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface ListSdOptions {
  json?: boolean;
}

export function createListCommand() {
  return new Command('list')
    .description('List storage directories')
    .option('--json', 'Output as JSON')
    .action(async (options: ListSdOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const sds = await client.listStorageDirs();

        if (options.json) {
          console.log(JSON.stringify(sds, null, 2));
          return;
        }

        if (sds.length === 0) {
          console.log(chalk.dim('No storage directories found.'));
          return;
        }

        for (const sd of sds) {
          console.log(`${chalk.bold(sd.name)} ${chalk.dim(`(${sd.id})`)}`);
          console.log(chalk.dim(`  ${sd.path}`));
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to list storage directories:'), message);
        process.exit(1);
      }
    });
}

export const listCommand = createListCommand();
