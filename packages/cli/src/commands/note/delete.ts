import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import readline from 'readline';
import type { NoteCache } from '@notecove/shared';
import { NoteShowResponseSchema } from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

interface DeleteNoteOptions {
  force?: boolean;
  json?: boolean;
  jsonSchema?: boolean;
}

async function confirmDelete(noteTitle: string): Promise<boolean> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(
      chalk.yellow(`Are you sure you want to delete "${noteTitle}"? (y/N) `),
      (answer) => {
        rl.close();
        resolve(answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes');
      }
    );
  });
}

export function createDeleteCommand() {
  return jsonSchemaOption(new Command('delete'))
    .description('Delete a note')
    .argument('<id>', 'Note ID (full or prefix)')
    .option('--force', 'Skip confirmation prompt')
    .option('--json', 'Output as JSON')
    .action(async (id: string, options: DeleteNoteOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(NoteShowResponseSchema);
        return;
      }
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        // Fetch note to show title in confirmation. getNote() returns the same
        // show-shape superset as `note show` (may include content/contentJson/
        // historicalAt), not plain NoteCache.
        const note = (await client.getNote(id, 'text')) as NoteCache & {
          content?: string;
          contentJson?: unknown;
          historicalAt?: number;
        };

        // Confirm deletion unless --force is specified or stdin is not a TTY
        if (!options.force && process.stdin.isTTY) {
          const confirmed = await confirmDelete(note.title);
          if (!confirmed) {
            console.log(chalk.yellow('Deletion cancelled.'));
            return;
          }
        }

        await client.deleteNote(id);

        if (options.json) {
          printJson(NoteShowResponseSchema, note);
          return;
        }

        console.log(chalk.green('✓ Note deleted successfully'));
        console.log(chalk.dim(`ID: ${note.id}`));
        console.log(chalk.dim('The note has been moved to Recently Deleted.'));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('Failed to delete note:'), message);
        process.exit(1);
      }
    });
}

export const deleteCommand = createDeleteCommand();
