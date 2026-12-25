import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { commentFormatOption } from '../../utils/options.js';
import type { CommentInputFormat } from '../../types.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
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

        const { config } = getConfigOrFail();
        const client = await getClient(config);

        try {
          const result = await client.editChannelMessage(
            channelId,
            messageId,
            content,
            options.format
          );

          if (options.json) {
            printJson(MessageMutationResultSchema, result);
            return;
          }

          if (result.success) {
            console.log(chalk.green('Message edited'));
            console.log(chalk.gray(`Message ID: ${messageId}`));
          } else {
            console.error(chalk.red('Failed to edit message'));
            process.exit(1);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(chalk.red('Failed to edit message:'), message);
          process.exit(1);
        }
      }
    );
}

export const editMessageCommand = createEditMessageCommand();
