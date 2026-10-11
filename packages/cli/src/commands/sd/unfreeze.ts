import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { fail, resolveSd } from './shared.js';

export function createUnfreezeCommand() {
  return new Command('unfreeze')
    .description(
      'Make a frozen storage directory editable again (one that was encrypted or decrypted elsewhere)'
    )
    .argument('<sd>', 'Storage directory ID or name')
    .action(async (ref: string) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);
      try {
        const sd = await resolveSd(client, ref);
        await client.unfreezeStorageDir(sd.id);
        console.log(chalk.green(`✓ "${sd.name}" is editable again`));
      } catch (err) {
        fail('Failed to unfreeze', err);
      }
    });
}

export const unfreezeCommand = createUnfreezeCommand();
