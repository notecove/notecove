import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import readline from 'readline';
import { FolderShowResponseSchema } from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

interface DeleteFolderOptions {
  recursive?: boolean;
  force?: boolean;
  json?: boolean;
  jsonSchema?: boolean;
}

export function createDeleteCommand() {
  return jsonSchemaOption(new Command('delete'))
    .description('Delete a folder')
    .argument('<id>', 'Folder ID')
    .option('--recursive', 'Delete folder and all descendants (cascade mode)')
    .option('--force', 'Skip confirmation prompt')
    .option('--json', 'Output as JSON')
    .action(async (folderId: string, options: DeleteFolderOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(FolderShowResponseSchema);
        return;
      }
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        // Get folder details for confirmation
        const result = await client.getFolder(folderId);
        const { folder } = result;

        if (!options.force && process.stdin.isTTY) {
          // Show what will happen
          console.log(chalk.bold(`Folder: ${folder.name}`));
          console.log(chalk.dim(`Path:   ${folder.path}`));
          console.log(`  Notes:    ${folder.noteCount}`);
          console.log(`  Tasks:    ${folder.taskCount}`);
          console.log(`  Children: ${folder.childCount}`);
          console.log();

          if (options.recursive) {
            console.log(
              chalk.yellow(
                'This will delete the folder and ALL descendant folders. Notes will be moved to the parent folder.'
              )
            );
          } else {
            console.log(
              chalk.yellow('Child folders and notes will be moved to the parent folder.')
            );
          }

          // Interactive confirmation
          const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
          });

          const answer = await new Promise<string>((resolve) => {
            rl.question('Are you sure? (y/N) ', resolve);
          });
          rl.close();

          if (!answer || !['y', 'yes'].includes(answer.toLowerCase())) {
            console.log('Deletion cancelled.');
            return;
          }
        }

        await client.deleteFolder(folderId, { recursive: options.recursive });

        if (options.json) {
          printJson(FolderShowResponseSchema, folder);
          return;
        }

        console.log(chalk.green(`✓ Folder "${folder.name}" deleted successfully`));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to delete folder:'), message);
        process.exit(1);
      }
    });
}

export const deleteCommand = createDeleteCommand();
