import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { resolveSecret } from '../../utils/secret-input.js';
import { fail, isInteractive, resolveSd } from './shared.js';

interface Options {
  localPasswordFile?: string;
}

export function createUnlockModeCommand() {
  return new Command('unlock-mode')
    .description('Choose how an encrypted storage directory unlocks on this device')
    .argument('<sd>', 'Storage directory ID or name')
    .argument(
      '<mode>',
      '"passwordless" (system keychain) or "password" (asks for a local password)'
    )
    .option(
      '--local-password-file <path>',
      'For password mode: the local password ("-" for stdin). Also: NOTECOVE_LOCAL_PASSWORD'
    )
    .action(async (ref: string, mode: string, options: Options) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);
      try {
        if (mode !== 'passwordless' && mode !== 'password') {
          throw new Error('Mode must be "passwordless" or "password"');
        }
        const sd = await resolveSd(client, ref);
        const localPassword =
          mode === 'password'
            ? await resolveSecret({
                label: 'local password',
                file: options.localPasswordFile,
                fileOption: '--local-password-file',
                envVar: 'NOTECOVE_LOCAL_PASSWORD',
                interactive: isInteractive(),
                confirm: true,
              })
            : undefined;
        const { status } = await client.setStorageDirUnlockMode(sd.id, mode, localPassword);
        if (status === 'passwordless-unavailable') {
          throw new Error('Passwordless unlock needs the system keychain, which is not available');
        }
        if (status === 'local-password-required') {
          throw new Error('Password mode needs a local password');
        }
        if (status === 'locked') throw new Error(`"${sd.name}" is locked; unlock it first`);
        console.log(
          chalk.green(
            `✓ "${sd.name}" now unlocks ${mode === 'password' ? 'with a local password' : 'automatically'} on this device`
          )
        );
      } catch (err) {
        fail('Failed to change unlock mode', err);
      }
    });
}

export const unlockModeCommand = createUnlockModeCommand();
