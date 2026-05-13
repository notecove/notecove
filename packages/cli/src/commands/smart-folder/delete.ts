import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import readline from 'readline';

interface DeleteSmartFolderOptions {
  force?: boolean;
  json?: boolean;
}

export function createDeleteCommand() {
  return new Command('delete')
    .description('Delete a smart folder')
    .argument('<id>', 'Smart folder ID')
    .option('--force', 'Skip confirmation prompt')
    .option('--json', 'Output result as JSON')
    .action(async (id: string, options: DeleteSmartFolderOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        if (!options.force && process.stdin.isTTY) {
          const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
          });

          const answer = await new Promise<string>((resolve) => {
            rl.question(`Delete smart folder ${chalk.bold(id)}? (y/N) `, resolve);
          });
          rl.close();

          if (!answer || !['y', 'yes'].includes(answer.toLowerCase())) {
            console.log('Deletion cancelled.');
            return;
          }
        }

        const result = await client.deleteSmartFolder(id);

        if (options.json) {
          console.log(JSON.stringify(result, null, 2));
          return;
        }

        console.log(chalk.green(`✓ Smart folder deleted`));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to delete smart folder:'), message);
        process.exit(1);
      }
    });
}

export const deleteCommand = createDeleteCommand();
