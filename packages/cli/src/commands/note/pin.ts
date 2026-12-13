import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import { NoteCacheSchema } from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

interface PinNoteOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

export function createPinCommand() {
  return jsonSchemaOption(new Command('pin'))
    .description('Pin a note')
    .argument('<id>', 'Note ID (full or prefix)')
    .option('--json', 'Output updated note as JSON')
    .action(async (id: string, options: PinNoteOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(NoteCacheSchema);
        return;
      }
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const note = await client.updateNote(id, { pinned: true });
        if (options.json) {
          printJson(NoteCacheSchema, note);
          return;
        }
        console.log(chalk.green(`✓ Note ${id} pinned`));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to pin note:'), message);
        process.exit(1);
      }
    });
}

export function createUnpinCommand() {
  return jsonSchemaOption(new Command('unpin'))
    .description('Unpin a note')
    .argument('<id>', 'Note ID (full or prefix)')
    .option('--json', 'Output updated note as JSON')
    .action(async (id: string, options: PinNoteOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(NoteCacheSchema);
        return;
      }
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const note = await client.updateNote(id, { pinned: false });
        if (options.json) {
          printJson(NoteCacheSchema, note);
          return;
        }
        console.log(chalk.green(`✓ Note ${id} unpinned`));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to unpin note:'), message);
        process.exit(1);
      }
    });
}

export const pinCommand = createPinCommand();
export const unpinCommand = createUnpinCommand();
