import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import readline from 'readline';
import type { NoteCache } from '@notecove/shared';

interface DeleteNoteOptions {
  force?: boolean;
  json?: boolean;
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
  return new Command('delete')
    .description('Delete a note')
    .argument('<id>', 'Note ID (full or prefix)')
    .option('--force', 'Skip confirmation prompt')
    .option('--json', 'Output as JSON')
    .action(async (id: string, options: DeleteNoteOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        // Fetch note to show title in confirmation
        const note = (await client.getNote(id, 'text')) as NoteCache;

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
          console.log(JSON.stringify(note, null, 2));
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
