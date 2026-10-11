import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { fail, resolveSd } from './shared.js';

export function createRemoveSlotCommand() {
  return new Command('remove-slot')
    .description(
      'Remove a key slot (passphrase or recovery key). Does not re-key: anyone who already unlocked keeps access'
    )
    .argument('<sd>', 'Storage directory ID or name')
    .argument('<slotId>', 'Slot ID (see "sd status <sd>")')
    .action(async (ref: string, slotId: string) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);
      try {
        const sd = await resolveSd(client, ref);
        const result = await client.removeStorageDirSlot(sd.id, slotId);
        if (result.status === 'refused') {
          throw new Error(
            result.reason === 'last-passphrase-slot'
              ? 'That is the last passphrase slot; add another passphrase first'
              : 'The recovery slot cannot be removed'
          );
        }
        console.log(chalk.green(`✓ Slot ${slotId} removed from "${sd.name}"`));
      } catch (err) {
        fail('Failed to remove slot', err);
      }
    });
}

export const removeSlotCommand = createRemoveSlotCommand();
