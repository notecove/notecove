import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { ChannelPurgeResultSchema } from '@notecove/shared/schemas';

interface ChannelPurgeOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

export function createPurgeCommand(): Command {
  return jsonSchemaOption(new Command('purge'))
    .description('Permanently delete a soft-deleted chat channel')
    .argument('<channel-id>', 'Channel ID')
    .option('--json', 'Output as JSON')
    .action(async (channelId: string, options: ChannelPurgeOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(ChannelPurgeResultSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.purgeChannel(channelId);

        if (options.json) {
          printJson(ChannelPurgeResultSchema, result);
          return;
        }

        if (result.success) {
          console.log(chalk.green('Channel permanently deleted'));
          console.log(chalk.gray(`Channel ID: ${channelId}`));
        } else {
          console.error(chalk.red('Failed to purge channel'));
          process.exit(1);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to purge channel:'), message);
        process.exit(1);
      }
    });
}

export const purgeCommand = createPurgeCommand();
