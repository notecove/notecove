import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface RenameFolderOptions {
  json?: boolean;
}

export function createRenameCommand() {
  return new Command('rename')
    .description('Rename a folder')
    .argument('<id>', 'Folder ID')
    .argument('<new-name>', 'New folder name')
    .option('--json', 'Output as JSON')
    .action(async (folderId: string, newName: string, options: RenameFolderOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.renameFolder(folderId, newName);

        if (options.json) {
          console.log(JSON.stringify(result.folder, null, 2));
          return;
        }

        console.log(chalk.green('✓ Folder renamed successfully'));
        console.log(chalk.dim(`Path: ${result.folder.path}`));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to rename folder:'), message);
        process.exit(1);
      }
    });
}

export const renameCommand = createRenameCommand();
