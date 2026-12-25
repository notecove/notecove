import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { userOption } from '../../utils/options.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { ReactionResultSchema } from '@notecove/shared/schemas';

interface ChannelReactOptions {
  json?: boolean;
  jsonSchema?: boolean;
  user: string;
}

export function createReactCommand(): Command {
  return jsonSchemaOption(new Command('react'))
    .description('Add an emoji reaction to a message in a chat channel')
    .argument('<channel-id>', 'Channel ID')
    .argument('<message-id>', 'Message ID to react to')
    .argument('<emoji>', 'Emoji to react with')
    .addOption(userOption())
    .option('--json', 'Output as JSON')
    .action(
      async (channelId: string, messageId: string, emoji: string, options: ChannelReactOptions) => {
        if (options.jsonSchema) {
          printJsonSchema(ReactionResultSchema);
          return;
        }

        const { config } = getConfigOrFail();
        const client = await getClient(config);

        try {
          const result = await client.reactToChannelMessage(
            channelId,
            messageId,
            emoji,
            options.user
          );

          if (options.json) {
            printJson(ReactionResultSchema, result);
            return;
          }

          if (result.success) {
            console.log(chalk.green('Reaction added'));
            console.log(chalk.gray(`Reaction ID: ${result.reactionId}`));
          } else {
            console.error(chalk.red('Failed to add reaction'));
            process.exit(1);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(chalk.red('Failed to add reaction:'), message);
          process.exit(1);
        }
      }
    );
}

export const reactCommand = createReactCommand();
