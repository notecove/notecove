import { Command } from 'commander';
import chalk from 'chalk';
import { userOption, commentFormatOption } from '../../utils/options.js';
import type { CommentInputFormat } from '../../types.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { runChannelMutationCommand } from '../../utils/channel-mutation-command.js';
import { ReplyResultSchema } from '@notecove/shared/schemas';

interface ChannelReplyOptions {
  json?: boolean;
  jsonSchema?: boolean;
  format?: CommentInputFormat;
  user: string;
}

export function createReplyCommand(): Command {
  return jsonSchemaOption(new Command('reply'))
    .description('Reply to a message in a chat channel')
    .argument('<channel-id>', 'Channel ID')
    .argument('<message-id>', 'Message ID to reply to')
    .argument('<content>', 'Reply content')
    .addOption(commentFormatOption())
    .addOption(userOption())
    .option('--json', 'Output as JSON')
    .action(
      async (
        channelId: string,
        messageId: string,
        content: string,
        options: ChannelReplyOptions
      ) => {
        if (options.jsonSchema) {
          printJsonSchema(ReplyResultSchema);
          return;
        }

        await runChannelMutationCommand({
          json: options.json,
          failureMessage: 'Failed to post reply',
          call: (client) =>
            client.replyToChannelMessage(
              channelId,
              messageId,
              content,
              options.user,
              options.format
            ),
          printResult: (result) => printJson(ReplyResultSchema, result),
          onSuccess: (result) => {
            console.log(chalk.green('Reply posted'));
            console.log(chalk.gray(`Reply ID: ${result.replyId}`));
          },
        });
      }
    );
}

export const replyCommand = createReplyCommand();
