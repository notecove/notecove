import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

export const openCommand = new Command('open')
  .description('Open a folder in the desktop app')
  .argument('<id>', 'Folder ID')
  .action(async (id: string) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      await client.openFolder(id);
      console.log(chalk.green(`✓ Opened folder ${id} in desktop app`));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to open folder:'), message);
      process.exit(1);
    }
  });
