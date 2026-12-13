import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import { FolderResponseSchema } from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

interface CreateFolderOptions {
  parent?: string;
  sd?: string;
  json?: boolean;
  jsonSchema?: boolean;
}

export function createCreateCommand() {
  return jsonSchemaOption(new Command('create'))
    .description('Create a new folder')
    .argument('<name>', 'Folder name')
    .option('--parent <id>', 'Parent folder ID')
    .option('--sd <sdId>', 'Storage directory ID')
    .option('--json', 'Output as JSON')
    .action(async (name: string, options: CreateFolderOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(FolderResponseSchema);
        return;
      }
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        let sdId: string;

        if (options.parent) {
          // Derive sdId from parent folder — it determines which SD the new folder belongs to
          const parentResult = await client.getFolder(options.parent);
          const parentSdId = parentResult.folder.sdId;
          if (options.sd && options.sd !== parentSdId) {
            console.error(
              chalk.red(
                `--sd ${chalk.bold(options.sd)} does not match the parent folder's storage directory ${chalk.bold(parentSdId)}`
              )
            );
            process.exit(1);
          }
          sdId = parentSdId;
        } else if (options.sd) {
          sdId = options.sd;
        } else {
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
          printJson(FolderResponseSchema, result.folder);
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
