import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { ChannelListResponseSchema } from '@notecove/shared/schemas';
import { resolveSd } from '../sd/shared.js';

interface ChannelListOptions {
  sd: string;
  json?: boolean;
  jsonSchema?: boolean;
}

export function createListCommand(): Command {
  return jsonSchemaOption(new Command('list'))
    .description('List chat channels in a storage directory')
    .requiredOption('--sd <ref>', 'Storage directory ID or name')
    .option('--json', 'Output as JSON')
    .action(async (options: ChannelListOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(ChannelListResponseSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const sd = await resolveSd(client, options.sd);
        const channels = await client.listChannels(sd.id);

        if (options.json) {
          printJson(ChannelListResponseSchema, channels);
          return;
        }

        if (channels.length === 0) {
          console.log(chalk.yellow('No channels found'));
          return;
        }

        console.log(chalk.bold(`\nChannels in ${sd.name} (${channels.length}):\n`));
        for (const channel of channels) {
          console.log(
            `${chalk.cyan(channel.name)} ${chalk.dim(`(${channel.id})`)} — ${channel.participants.length} participant(s)`
          );
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to list channels:'), message);
        process.exit(1);
      }
    });
}

export const listCommand = createListCommand();
