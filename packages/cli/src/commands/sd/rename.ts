import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SdBasicInfoSchema } from '@notecove/shared/schemas';

interface RenameSdOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

function createRenameCommand() {
  return jsonSchemaOption(
    new Command('rename')
      .description('Rename a storage directory')
      .argument('<id>', 'Storage directory ID')
      .argument('<name>', 'New name for the storage directory')
      .option('--json', 'Output as JSON')
  ).action(async (sdId: string, name: string, options: RenameSdOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(SdBasicInfoSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const sd = await client.renameStorageDir(sdId, name);

      if (options.json) {
        printJson(SdBasicInfoSchema, sd);
        return;
      }

      console.log(chalk.green(`✓ Storage directory renamed to "${sd.name}"`));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to rename storage directory:'), message);
      process.exit(1);
    }
  });
}

export const renameCommand = createRenameCommand();
