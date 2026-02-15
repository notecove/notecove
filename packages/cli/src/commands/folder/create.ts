import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface CreateFolderOptions {
  parent?: string;
  sd?: string;
  json?: boolean;
}

export function createCreateCommand() {
  return new Command('create')
    .description('Create a new folder')
    .argument('<name>', 'Folder name')
    .option('--parent <id>', 'Parent folder ID')
    .option('--sd <sdId>', 'Storage directory ID')
    .option('--json', 'Output as JSON')
    .action(async (name: string, options: CreateFolderOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        // If no SD specified, use the first active SD
        let sdId = options.sd;
        if (!sdId) {
          const foldersResult = await client.listFolders();
          if (foldersResult.folders.length === 0) {
            console.error(chalk.red('No storage directories found'));
            process.exit(1);
          }
          if (foldersResult.folders.length > 1) {
            console.error(
              chalk.red('Multiple storage directories found. Please specify one with --sd <sdId>')
            );
            console.log('\nAvailable storage directories:');
            for (const sd of foldersResult.folders) {
              console.log(`  ${sd.sdName} ${chalk.dim(`(${sd.sdId})`)}`);
            }
            process.exit(1);
          }
          sdId = foldersResult.folders[0].sdId;
        }

        const result = await client.createFolder({
          name,
          parentId: options.parent || null,
          sdId,
        });

        if (options.json) {
          console.log(JSON.stringify(result.folder, null, 2));
          return;
        }

        console.log(chalk.green('✓ Folder created successfully'));
        console.log(chalk.dim(`ID:   ${result.folder.id}`));
        console.log(chalk.dim(`Path: ${result.folder.path}`));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to create folder:'), message);
        process.exit(1);
      }
    });
}

export const createCommand = createCreateCommand();
