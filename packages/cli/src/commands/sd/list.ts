import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import { SD_LIST_FORMAT } from '../../utils/json-format.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SdListResultSchema } from '@notecove/shared/schemas';

interface ListSdOptions {
  json?: boolean;
  jsonFormat?: boolean;
  jsonSchema?: boolean;
}

export function createListCommand() {
  return jsonSchemaOption(
    new Command('list')
      .description('List storage directories')
      .option('--json', 'Output as JSON')
      .option('--json-format', 'Describe the --json output schema and exit')
  ).action(async (options: ListSdOptions) => {
    if (options.jsonFormat) {
      console.log(SD_LIST_FORMAT);
      return;
    }

    if (options.jsonSchema) {
      printJsonSchema(SdListResultSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const sds = await client.listStorageDirs();

      if (options.json) {
        printJson(SdListResultSchema, sds);
        return;
      }

      if (sds.length === 0) {
        console.log(chalk.dim('No storage directories found.'));
        return;
      }

      for (const sd of sds) {
        console.log(`${chalk.bold(sd.name)} ${chalk.dim(`(${sd.id})`)}`);
        console.log(chalk.dim(`  ${sd.path}`));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to list storage directories:'), message);
      process.exit(1);
    }
  });
}

export const listCommand = createListCommand();
