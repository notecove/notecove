import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

export const pinCommand = new Command('pin')
  .description('Pin a note')
  .argument('<id>', 'Note ID (full or prefix)')
  .action(async (id: string) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      await client.updateNote(id, { pinned: true });
      console.log(chalk.green(`✓ Note ${id} pinned`));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to pin note:'), message);
      process.exit(1);
    }
  });

export const unpinCommand = new Command('unpin')
  .description('Unpin a note')
  .argument('<id>', 'Note ID (full or prefix)')
  .action(async (id: string) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      await client.updateNote(id, { pinned: false });
      console.log(chalk.green(`✓ Note ${id} unpinned`));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to unpin note:'), message);
      process.exit(1);
    }
  });
