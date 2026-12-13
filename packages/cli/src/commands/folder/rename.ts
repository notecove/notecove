import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import { FolderMutationResponseSchema } from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

interface RenameFolderOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

export function createRenameCommand() {
  return jsonSchemaOption(new Command('rename'))
    .description('Rename a folder')
    .argument('<id>', 'Folder ID')
    .argument('<new-name>', 'New folder name')
    .option('--json', 'Output as JSON')
    .action(async (folderId: string, newName: string, options: RenameFolderOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(FolderMutationResponseSchema);
        return;
      }
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.renameFolder(folderId, newName);

        if (options.json) {
          printJson(FolderMutationResponseSchema, result.folder);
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
