import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { ChannelMutationResultSchema } from '@notecove/shared/schemas';

interface ChannelRestoreOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

export function createRestoreCommand(): Command {
  return jsonSchemaOption(new Command('restore'))
    .description('Restore a soft-deleted chat channel')
    .argument('<channel-id>', 'Channel ID')
    .option('--json', 'Output as JSON')
    .action(async (channelId: string, options: ChannelRestoreOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(ChannelMutationResultSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.restoreChannel(channelId);

        if (options.json) {
          printJson(ChannelMutationResultSchema, result);
          return;
        }

        if (result.success) {
          console.log(chalk.green('Channel restored'));
          console.log(chalk.gray(`Channel ID: ${channelId}`));
        } else {
          console.error(chalk.red('Failed to restore channel'));
          process.exit(1);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to restore channel:'), message);
        process.exit(1);
      }
    });
}

export const restoreCommand = createRestoreCommand();
