import { Command } from 'commander';
import chalk from 'chalk';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { runChannelMutationCommand } from '../../utils/channel-mutation-command.js';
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

      await runChannelMutationCommand({
        json: options.json,
        failureMessage: 'Failed to purge channel',
        call: (client) => client.purgeChannel(channelId),
        printResult: (result) => printJson(ChannelPurgeResultSchema, result),
        onSuccess: () => {
          console.log(chalk.green('Channel permanently deleted'));
          console.log(chalk.gray(`Channel ID: ${channelId}`));
        },
      });
    });
}

export const purgeCommand = createPurgeCommand();
