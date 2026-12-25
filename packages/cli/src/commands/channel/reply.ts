import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { userOption, commentFormatOption } from '../../utils/options.js';
import type { CommentInputFormat } from '../../types.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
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

        const { config } = getConfigOrFail();
        const client = await getClient(config);

        try {
          const result = await client.replyToChannelMessage(
            channelId,
            messageId,
            content,
            options.user,
            options.format
          );

          if (options.json) {
            printJson(ReplyResultSchema, result);
            return;
          }

          if (result.success) {
            console.log(chalk.green('Reply posted'));
            console.log(chalk.gray(`Reply ID: ${result.replyId}`));
          } else {
            console.error(chalk.red('Failed to post reply'));
            process.exit(1);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(chalk.red('Failed to post reply:'), message);
          process.exit(1);
        }
      }
    );
}

export const replyCommand = createReplyCommand();
