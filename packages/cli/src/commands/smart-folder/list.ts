import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface ListSmartFolderOptions {
  sd?: string;
  json?: boolean;
}

export function createListCommand() {
  return new Command('list')
    .description('List smart folders')
    .option('--sd <sdId>', 'Filter by storage directory ID')
    .option('--json', 'Output as JSON')
    .action(async (options: ListSmartFolderOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.listSmartFolders(options.sd);

        if (options.json) {
          console.log(JSON.stringify(result.smartFolders, null, 2));
          return;
        }

        if (result.smartFolders.length === 0) {
          console.log(chalk.dim('No smart folders found'));
          return;
        }

        for (const sf of result.smartFolders) {
          const icon = sf.icon ? `${sf.icon as string} ` : '';
          console.log(
            `${icon}${chalk.bold(sf.name as string)} ${chalk.dim(`(${sf.id as string})`)}`
          );
          console.log(chalk.dim(`  SD: ${sf.sdId as string}`));
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to list smart folders:'), message);
        process.exit(1);
      }
    });
}

export const listCommand = createListCommand();
