import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface RemoveSdOptions {
  force?: boolean;
  json?: boolean;
}

export function createRemoveCommand() {
  return new Command('remove')
    .description('Remove a storage directory from Notecove (does not delete files on disk)')
    .argument('<id>', 'Storage directory ID')
    .option('--force', 'Confirm the removal (required)')
    .option('--json', 'Output as JSON')
    .action(async (sdId: string, options: RemoveSdOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.deleteStorageDir(sdId, options.force ?? false);

        if (options.json) {
          console.log(JSON.stringify(result, null, 2));
          return;
        }

        console.log(chalk.green(`✓ Storage directory removed`));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to remove storage directory:'), message);
        process.exit(1);
      }
    });
}

export const removeCommand = createRemoveCommand();
