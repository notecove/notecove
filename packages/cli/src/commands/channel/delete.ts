import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { ChannelMutationResultSchema } from '@notecove/shared/schemas';

interface ChannelDeleteOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

export function createDeleteCommand(): Command {
  return jsonSchemaOption(new Command('delete'))
    .description('Soft-delete a chat channel')
    .argument('<channel-id>', 'Channel ID')
    .option('--json', 'Output as JSON')
    .action(async (channelId: string, options: ChannelDeleteOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(ChannelMutationResultSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const result = await client.deleteChannel(channelId);

        if (options.json) {
          printJson(ChannelMutationResultSchema, result);
          return;
        }

        if (result.success) {
          console.log(chalk.green('Channel deleted'));
          console.log(chalk.gray(`Channel ID: ${channelId}`));
        } else {
          console.error(chalk.red('Failed to delete channel'));
          process.exit(1);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to delete channel:'), message);
        process.exit(1);
      }
    });
}

export const deleteCommand = createDeleteCommand();
