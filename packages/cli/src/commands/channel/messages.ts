import { Command, InvalidArgumentError } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { MessageListWithCursorResponseSchema } from '@notecove/shared/schemas';

interface ChannelMessagesOptions {
  since?: string;
  limit?: string;
  json?: boolean;
  jsonSchema?: boolean;
}

export function createMessagesCommand(): Command {
  return jsonSchemaOption(new Command('messages'))
    .description('List messages in a chat channel')
    .argument('<channel-id>', 'Channel ID')
    .option('--since <cursor>', 'Opaque cursor returned as nextCursor from a previous page')
    .option('--limit <n>', 'Maximum number of messages to return (default 50)', (value) => {
      const n = Number(value);
      if (!Number.isFinite(n) || n <= 0) {
        throw new InvalidArgumentError('must be a positive number');
      }
      return value;
    })
    .option('--json', 'Output as JSON')
    .action(async (channelId: string, options: ChannelMessagesOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(MessageListWithCursorResponseSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.listChannelMessages(channelId, {
          since: options.since,
          limit: options.limit !== undefined ? Number(options.limit) : undefined,
        });

        if (options.json) {
          printJson(MessageListWithCursorResponseSchema, result);
          return;
        }

        if (result.messages.length === 0) {
          console.log(chalk.yellow('No messages found'));
          return;
        }

        for (const message of result.messages) {
          const date = new Date(message.created).toLocaleString();
          console.log(chalk.bold(message.authorName) + chalk.gray(` (@${message.authorHandle})`));
          console.log(chalk.gray(`  ${date}`));
          console.log(`  ${message.content}`);
          console.log();
        }

        if (result.nextCursor) {
          console.log(chalk.dim(`Next cursor: ${result.nextCursor}`));
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to list messages:'), message);
        process.exit(1);
      }
    });
}

export const messagesCommand = createMessagesCommand();
