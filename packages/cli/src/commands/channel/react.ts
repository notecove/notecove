import { Command } from 'commander';
import chalk from 'chalk';
import { userOption } from '../../utils/options.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { runChannelMutationCommand } from '../../utils/channel-mutation-command.js';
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

        await runChannelMutationCommand({
          json: options.json,
          failureMessage: 'Failed to add reaction',
          call: (client) => client.reactToChannelMessage(channelId, messageId, emoji, options.user),
          printResult: (result) => printJson(ReactionResultSchema, result),
          onSuccess: (result) => {
            console.log(chalk.green('Reaction added'));
            console.log(chalk.gray(`Reaction ID: ${result.reactionId}`));
          },
        });
      }
    );
}

export const reactCommand = createReactCommand();
