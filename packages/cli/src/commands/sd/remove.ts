import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SuccessResultSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

interface RemoveSdOptions {
  force?: boolean;
  json?: boolean;
  jsonSchema?: boolean;
}

function createRemoveCommand() {
  return jsonSchemaOption(
    new Command('remove')
      .description('Remove a storage directory from Notecove (does not delete files on disk)')
      .argument('<id>', 'Storage directory ID')
      .option('--force', 'Confirm the removal (required)')
      .option('--json', 'Output as JSON')
  ).action(async (sdId: string, options: RemoveSdOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(SuccessResultSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const result = await client.deleteStorageDir(sdId, options.force ?? false);

      if (options.json) {
        printJson(SuccessResultSchema, result);
        return;
      }

      console.log(chalk.green(`✓ Storage directory removed`));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to remove storage directory:'), message);
      process.exit(1);
    }
  });
}

export const removeCommand = createRemoveCommand();
