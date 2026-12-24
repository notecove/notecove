import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SmartFolderListResponseSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

interface ListSmartFolderOptions {
  sd?: string;
  json?: boolean;
  jsonSchema?: boolean;
}

export function createListCommand() {
  return jsonSchemaOption(
    new Command('list')
      .description('List smart folders')
      .option('--sd <sdId>', 'Filter by storage directory ID')
      .option('--json', 'Output as JSON')
  ).action(async (options: ListSmartFolderOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(SmartFolderListResponseSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const result = await client.listSmartFolders(options.sd);

      if (options.json) {
        printJson(SmartFolderListResponseSchema, result.smartFolders);
        return;
      }

      if (result.smartFolders.length === 0) {
        console.log(chalk.dim('No smart folders found'));
        return;
      }

      for (const sf of result.smartFolders) {
        const icon = sf.icon ? `${sf.icon} ` : '';
        console.log(`${icon}${chalk.bold(sf.name)} ${chalk.dim(`(${sf.id})`)}`);
        console.log(chalk.dim(`  SD: ${sf.sdId}`));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to list smart folders:'), message);
      process.exit(1);
    }
  });
}

export const listCommand = createListCommand();
