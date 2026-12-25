import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { ChannelCreateResultSchema } from '@notecove/shared/schemas';
import { resolveSd } from '../sd/shared.js';

interface ChannelCreateOptions {
  sd: string;
  participants?: string;
  json?: boolean;
  jsonSchema?: boolean;
}

export function createCreateCommand(): Command {
  return jsonSchemaOption(new Command('create'))
    .description('Create a new chat channel')
    .argument('<name>', 'Channel name')
    .requiredOption('--sd <ref>', 'Storage directory ID or name')
    .option('--participants <list>', 'Comma-separated list of participant user IDs')
    .option('--json', 'Output as JSON')
    .action(async (name: string, options: ChannelCreateOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(ChannelCreateResultSchema);
        return;
      }

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const sd = await resolveSd(client, options.sd);
        const participants = options.participants
          ? options.participants.split(',').map((p) => p.trim())
          : undefined;

        const result = await client.createChannel({ sdId: sd.id, name, participants });

        if (options.json) {
          printJson(ChannelCreateResultSchema, result);
          return;
        }

        console.log(chalk.green('✓ Channel created'));
        console.log(chalk.dim(`ID:   ${result.channel.id}`));
        console.log(chalk.dim(`Name: ${result.channel.name}`));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to create channel:'), message);
        process.exit(1);
      }
    });
}

export const createCommand = createCreateCommand();
