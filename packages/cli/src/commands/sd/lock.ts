import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { fail, resolveSd } from './shared.js';

export function createLockCommand() {
  return new Command('lock')
    .description('Lock an encrypted storage directory that asks for a password on this device')
    .argument('<sd>', 'Storage directory ID or name')
    .action(async (ref: string) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);
      try {
        const sd = await resolveSd(client, ref);
        const result = await client.lockStorageDir(sd.id);
        if (result.status !== 'locked') {
          throw new Error(
            `"${sd.name}" cannot be locked: only directories that ask for a password on this device can be (see "sd unlock-mode")`
          );
        }
        console.log(chalk.green(`✓ "${sd.name}" locked`));
      } catch (err) {
        fail('Failed to lock', err);
      }
    });
}

export const lockCommand = createLockCommand();
