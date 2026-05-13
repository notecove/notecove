import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface QuerySmartFolderOptions {
  limit?: string;
  json?: boolean;
}

export function createQueryCommand() {
  return new Command('query')
    .description('Run a smart folder query and return matching items')
    .argument('<id>', 'Smart folder ID')
    .option('--limit <n>', 'Maximum number of results')
    .option('--json', 'Output as JSON')
    .action(async (id: string, options: QuerySmartFolderOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const limit = options.limit ? parseInt(options.limit, 10) : undefined;
        const result = await client.querySmartFolder(id, limit);

        if (options.json) {
          console.log(JSON.stringify(result.results, null, 2));
          return;
        }

        if (result.results.length === 0) {
          console.log(chalk.dim('No results'));
          return;
        }

        for (const item of result.results) {
          const title = item.title ? (item.title as string) : chalk.dim('(untitled)');
          console.log(`${chalk.bold(title)} ${chalk.dim(`(${item.id as string})`)}`);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to query smart folder:'), message);
        process.exit(1);
      }
    });
}

export const queryCommand = createQueryCommand();
