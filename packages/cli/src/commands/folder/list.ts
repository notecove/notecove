import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import { FOLDER_LIST_FORMAT } from '../../utils/json-format.js';
import { FolderListResponseSchema } from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

interface ListFolderOptions {
  json?: boolean;
  tree?: boolean;
  jsonFormat?: boolean;
  jsonSchema?: boolean;
}

export function createListCommand() {
  return jsonSchemaOption(new Command('list'))
    .description('List all folders')
    .option('--json', 'Output as JSON')
    .option('--json-format', 'Describe the --json output schema and exit')
    .option('--tree', 'Display as tree (default is flat list)')
    .action(async (options: ListFolderOptions) => {
      if (options.jsonFormat) {
        console.log(FOLDER_LIST_FORMAT);
        return;
      }
      if (options.jsonSchema) {
        printJsonSchema(FolderListResponseSchema);
        return;
      }
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.listFolders();

        if (options.json) {
          const folders = result.folders.flatMap((sd) => sd.folders);
          printJson(FolderListResponseSchema, folders);
          return;
        }

        for (const sd of result.folders) {
          console.log(chalk.bold(`\n${sd.sdName} (${sd.sdId}):`));

          if (sd.folders.length === 0) {
            console.log(chalk.dim('  No folders'));
            continue;
          }

          if (options.tree) {
            // Tree view
            const rootFolders = sd.folders.filter((f) => f.parentId === null);
            const printFolder = (folder: (typeof sd.folders)[0], indent = '') => {
              const counts = chalk.dim(`[${folder.noteCount}n ${folder.taskCount}t]`);
              console.log(`${indent}📁 ${folder.name} ${chalk.dim(`(${folder.id})`)} ${counts}`);

              const children = sd.folders.filter((f) => f.parentId === folder.id);
              children.sort((a, b) => a.order - b.order);
              children.forEach((child) => printFolder(child, indent + '  '));
            };

            rootFolders.sort((a, b) => a.order - b.order);
            rootFolders.forEach((folder) => printFolder(folder, '  '));
          } else {
            // Flat list with path
            const sorted = [...sd.folders].sort((a, b) => a.path.localeCompare(b.path));
            for (const folder of sorted) {
              const counts = chalk.dim(`[${folder.noteCount}n ${folder.taskCount}t]`);
              console.log(`  ${folder.path} ${chalk.dim(`(${folder.id})`)} ${counts}`);
            }
          }
        }
        console.log();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to list folders:'), message);
        process.exit(1);
      }
    });
}

export const listCommand = createListCommand();
