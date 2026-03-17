import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';

interface OpenOptions {
  heading?: string;
}

/**
 * Factory function to create a fresh open command instance.
 * Prevents Commander.js state leakage between tests.
 */
export function createOpenCommand(): Command {
  return new Command('open')
    .description('Open note in desktop app')
    .argument('<note-id>', 'Note ID to open')
    .option('--heading <id>', 'Heading ID to scroll to')
    .action(async (noteId: string, options: OpenOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        await client.openNote(noteId, options.heading, true);
        console.log(chalk.green(`✓ Opened note in desktop app`));
        if (options.heading) {
          console.log(chalk.dim(`  Scrolled to heading: ${options.heading}`));
        }
      } catch (error: unknown) {
        console.error(
          chalk.red('Failed to open note:'),
          error instanceof Error ? error.message : String(error)
        );
        process.exit(1);
      }
    });
}

export const openCommand = createOpenCommand();
