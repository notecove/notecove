import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface ShowSmartFolderOptions {
  json?: boolean;
}

export function createShowCommand() {
  return new Command('show')
    .description('Show smart folder details')
    .argument('<id>', 'Smart folder ID')
    .option('--json', 'Output as JSON')
    .action(async (id: string, options: ShowSmartFolderOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.getSmartFolder(id);
        const sf = result.smartFolder;

        if (options.json) {
          console.log(JSON.stringify(sf, null, 2));
          return;
        }

        const icon = sf.icon ? `${sf.icon as string} ` : '';
        console.log(`${icon}${chalk.bold(sf.name as string)}`);
        console.log(chalk.dim(`ID:   ${sf.id as string}`));
        console.log(chalk.dim(`SD:   ${sf.sdId as string}`));

        if (sf.filterJson) {
          try {
            const filter = JSON.parse(sf.filterJson as string) as Record<string, unknown>;
            console.log();
            console.log(chalk.bold('Filter:'));
            if (filter.itemTypes) console.log(`  Item types: ${JSON.stringify(filter.itemTypes)}`);
            if (filter.textSearch) console.log(`  Text search: ${filter.textSearch as string}`);
            if (filter.tagFilter) console.log(`  Tags: ${JSON.stringify(filter.tagFilter)}`);
          } catch {
            // ignore invalid filterJson
          }
        }

        if (sf.sortJson) {
          try {
            const sort = JSON.parse(sf.sortJson as string) as Record<string, unknown>;
            console.log();
            console.log(chalk.bold('Sort:'));
            console.log(`  ${sort.field as string} ${sort.direction as string}`);
          } catch {
            // ignore invalid sortJson
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to get smart folder:'), message);
        process.exit(1);
      }
    });
}

export const showCommand = createShowCommand();
