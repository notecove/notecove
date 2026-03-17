import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';

export function createReindexCommand(): Command {
  return new Command('reindex')
    .description('Reindex tags, links, and task-links for all notes from their stored content')
    .action(async () => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        console.log(chalk.dim('Reindexing note indexes…'));
        const result = await client.reindexIndexes();
        console.log(chalk.green(`✓ Reindexed ${result.count} note(s)`));
      } catch (error: unknown) {
        console.error(
          chalk.red('Failed to reindex:'),
          error instanceof Error ? error.message : String(error)
        );
        process.exit(1);
      }
    });
}
