import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { fail } from './shared.js';

export function createAutoLockCommand() {
  return new Command('auto-lock')
    .description(
      'Show or set the idle time after which password-protected encrypted directories lock'
    )
    .argument('[minutes]', 'Idle minutes, or "off"')
    .action(async (value: string | undefined) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);
      try {
        if (value === undefined) {
          const minutes = await client.getAutoLockMinutes();
          console.log(minutes === 0 ? 'Auto-lock is off' : `Auto-lock after ${minutes} minutes`);
          return;
        }
        const minutes = value === 'off' ? 0 : Number(value);
        if (!Number.isInteger(minutes) || minutes < 0 || minutes > 10080) {
          throw new Error('Give a whole number of minutes (up to 10080), or "off"');
        }
        await client.setAutoLockMinutes(minutes);
        console.log(minutes === 0 ? 'Auto-lock is off' : `Auto-lock after ${minutes} minutes`);
      } catch (err) {
        fail('Failed to change auto-lock', err);
      }
    });
}

export const autoLockCommand = createAutoLockCommand();
