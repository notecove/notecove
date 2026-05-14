import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { ApiError } from '../../client/api-client.js';
import chalk from 'chalk';

interface MoveFolderOptions {
  json?: boolean;
}

export function createMoveCommand() {
  return new Command('move')
    .description('Move a folder to a new parent (use "root" to move to root level)')
    .argument('<id>', 'Folder ID')
    .argument('<parent-id>', 'New parent folder ID, or "root" to move to root level')
    .option('--json', 'Output as JSON')
    .action(async (folderId: string, parentId: string, options: MoveFolderOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      const newParentId = parentId === 'root' ? null : parentId;

      try {
        const result = await client.moveFolder(folderId, newParentId);

        if (options.json) {
          console.log(JSON.stringify(result.folder, null, 2));
          return;
        }

        console.log(chalk.green('✓ Folder moved'));
        console.log(chalk.dim(`Path: ${result.folder.path}`));
      } catch (err) {
        if (err instanceof ApiError) {
          console.error(chalk.red('Failed to move folder:'), err.message);
          if (err.context) {
            console.error(chalk.dim(err.context));
          }
        } else {
          const message = err instanceof Error ? err.message : String(err);
          console.error(chalk.red('Failed to move folder:'), message);
        }
        process.exit(1);
      }
    });
}

export const moveCommand = createMoveCommand();
