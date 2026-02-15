import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface ShowFolderOptions {
  json?: boolean;
}

export function createShowCommand() {
  return new Command('show')
    .description('Show folder details')
    .argument('<id>', 'Folder ID')
    .option('--json', 'Output as JSON')
    .action(async (folderId: string, options: ShowFolderOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.getFolder(folderId);
        const { folder } = result;

        if (options.json) {
          console.log(JSON.stringify(folder, null, 2));
          return;
        }

        // Human-readable output
        console.log(chalk.bold(folder.name));
        console.log(chalk.dim(`ID:       ${folder.id}`));
        console.log(chalk.dim(`Path:     ${folder.path}`));
        console.log(chalk.dim(`SD:       ${folder.sdId}`));
        if (folder.parentId) {
          console.log(chalk.dim(`Parent:   ${folder.parentId}`));
        }
        console.log();
        console.log(`  Notes:    ${folder.noteCount}`);
        console.log(`  Tasks:    ${folder.taskCount}`);
        console.log(`  Children: ${folder.childCount}`);

        if (folder.children.length > 0) {
          console.log();
          console.log(chalk.bold('Children:'));
          for (const child of folder.children) {
            console.log(`  ${child.name} ${chalk.dim(`(${child.id})`)}`);
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to get folder:'), message);
        process.exit(1);
      }
    });
}

export const showCommand = createShowCommand();
