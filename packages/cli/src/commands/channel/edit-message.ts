import { Command } from 'commander';
import chalk from 'chalk';
import { commentFormatOption } from '../../utils/options.js';
import type { CommentInputFormat } from '../../types.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { runChannelMutationCommand } from '../../utils/channel-mutation-command.js';
import { MessageMutationResultSchema } from '@notecove/shared/schemas';

interface ChannelEditMessageOptions {
  json?: boolean;
  jsonSchema?: boolean;
  format?: CommentInputFormat;
}

export function createEditMessageCommand(): Command {
  return jsonSchemaOption(new Command('edit-message'))
    .description('Edit a message in a chat channel')
    .argument('<channel-id>', 'Channel ID')
    .argument('<message-id>', 'Message ID to edit')
    .argument('<content>', 'New message content')
    .addOption(commentFormatOption())
    .option('--json', 'Output as JSON')
    .action(
      async (
        channelId: string,
        messageId: string,
        content: string,
        options: ChannelEditMessageOptions
      ) => {
        if (options.jsonSchema) {
          printJsonSchema(MessageMutationResultSchema);
          return;
        }

        await runChannelMutationCommand({
          json: options.json,
          failureMessage: 'Failed to edit message',
          call: (client) =>
            client.editChannelMessage(channelId, messageId, content, options.format),
          printResult: (result) => printJson(MessageMutationResultSchema, result),
          onSuccess: () => {
            console.log(chalk.green('Message edited'));
            console.log(chalk.gray(`Message ID: ${messageId}`));
          },
        });
      }
    );
}

export const editMessageCommand = createEditMessageCommand();
