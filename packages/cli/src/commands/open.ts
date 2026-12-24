import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../utils/index.js';

/**
 * Root-level alias for 'note open'
 * Provides convenience: `notecove open <id>` instead of `notecove note open <id>`
 */
export const openCommand = new Command('open')
  .description('Open note or task in desktop app')
  .argument('<id>', 'Note or task ID to open')
  .option('--heading <id>', 'Heading ID to scroll to')
  .action(async (id: string, options: { heading?: string }) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      await client.openNote(id, options.heading);
      console.log(chalk.green(`✓ Opened in desktop app`));
      if (options.heading) {
        console.log(chalk.dim(`  Scrolled to heading: ${options.heading}`));
      }
    } catch (error: unknown) {
      console.error(
        chalk.red('Failed to open:'),
        error instanceof Error ? error.message : String(error)
      );
      process.exit(1);
    }
  });
