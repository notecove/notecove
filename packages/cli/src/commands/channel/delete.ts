import { Command } from 'commander';
import chalk from 'chalk';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { runChannelMutationCommand } from '../../utils/channel-mutation-command.js';
import { ChannelMutationResultSchema } from '@notecove/shared/schemas';

interface ChannelDeleteOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

export function createDeleteCommand(): Command {
  return jsonSchemaOption(new Command('delete'))
    .description('Soft-delete a chat channel')
    .argument('<channel-id>', 'Channel ID')
    .option('--json', 'Output as JSON')
    .action(async (channelId: string, options: ChannelDeleteOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(ChannelMutationResultSchema);
        return;
      }

      await runChannelMutationCommand({
        json: options.json,
        failureMessage: 'Failed to delete channel',
        call: (client) => client.deleteChannel(channelId),
        printResult: (result) => printJson(ChannelMutationResultSchema, result),
        onSuccess: () => {
          console.log(chalk.green('Channel deleted'));
          console.log(chalk.gray(`Channel ID: ${channelId}`));
        },
      });
    });
}

export const deleteCommand = createDeleteCommand();
