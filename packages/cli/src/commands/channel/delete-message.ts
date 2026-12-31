import { Command } from 'commander';
import chalk from 'chalk';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { runChannelMutationCommand } from '../../utils/channel-mutation-command.js';
import { MessageMutationResultSchema } from '@notecove/shared/schemas';

interface ChannelDeleteMessageOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

export function createDeleteMessageCommand(): Command {
  return jsonSchemaOption(new Command('delete-message'))
    .description('Soft-delete a message in a chat channel')
    .argument('<channel-id>', 'Channel ID')
    .argument('<message-id>', 'Message ID to delete')
    .option('--json', 'Output as JSON')
    .action(async (channelId: string, messageId: string, options: ChannelDeleteMessageOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(MessageMutationResultSchema);
        return;
      }

      await runChannelMutationCommand({
        json: options.json,
        failureMessage: 'Failed to delete message',
        call: (client) => client.deleteChannelMessage(channelId, messageId),
        printResult: (result) => printJson(MessageMutationResultSchema, result),
        onSuccess: () => {
          console.log(chalk.green('Message deleted'));
          console.log(chalk.gray(`Message ID: ${messageId}`));
        },
      });
    });
}

export const deleteMessageCommand = createDeleteMessageCommand();
