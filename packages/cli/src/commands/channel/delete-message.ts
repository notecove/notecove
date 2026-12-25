import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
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

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.deleteChannelMessage(channelId, messageId);

        if (options.json) {
          printJson(MessageMutationResultSchema, result);
          return;
        }

        if (result.success) {
          console.log(chalk.green('Message deleted'));
          console.log(chalk.gray(`Message ID: ${messageId}`));
        } else {
          console.error(chalk.red('Failed to delete message'));
          process.exit(1);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to delete message:'), message);
        process.exit(1);
      }
    });
}

export const deleteMessageCommand = createDeleteMessageCommand();
