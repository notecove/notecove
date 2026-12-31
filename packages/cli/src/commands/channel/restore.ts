import { Command } from 'commander';
import chalk from 'chalk';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { runChannelMutationCommand } from '../../utils/channel-mutation-command.js';
import { ChannelMutationResultSchema } from '@notecove/shared/schemas';

interface ChannelRestoreOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

export function createRestoreCommand(): Command {
  return jsonSchemaOption(new Command('restore'))
    .description('Restore a soft-deleted chat channel')
    .argument('<channel-id>', 'Channel ID')
    .option('--json', 'Output as JSON')
    .action(async (channelId: string, options: ChannelRestoreOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(ChannelMutationResultSchema);
        return;
      }

      await runChannelMutationCommand({
        json: options.json,
        failureMessage: 'Failed to restore channel',
        call: (client) => client.restoreChannel(channelId),
        printResult: (result) => printJson(ChannelMutationResultSchema, result),
        onSuccess: () => {
          console.log(chalk.green('Channel restored'));
          console.log(chalk.gray(`Channel ID: ${channelId}`));
        },
      });
    });
}

export const restoreCommand = createRestoreCommand();
