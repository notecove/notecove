import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { ChannelSchema } from '@notecove/shared/schemas';

interface ChannelShowOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

export function createShowCommand(): Command {
  return jsonSchemaOption(new Command('show'))
    .description('Show a chat channel')
    .argument('<channel-id>', 'Channel ID')
    .option('--json', 'Output as JSON')
    .action(async (channelId: string, options: ChannelShowOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(ChannelSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const channel = await client.getChannel(channelId);

        if (options.json) {
          printJson(ChannelSchema, channel);
          return;
        }

        console.log(chalk.bold(channel.name));
        console.log(chalk.dim(`ID: ${channel.id}`));
        console.log(chalk.dim(`Storage directory: ${channel.sdId}`));
        console.log(chalk.dim(`Participants: ${channel.participants.join(', ') || '(none)'}`));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to show channel:'), message);
        process.exit(1);
      }
    });
}

export const showCommand = createShowCommand();
