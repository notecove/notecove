import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { resolveSecret } from '../../utils/secret-input.js';
import { fail, isInteractive, resolveSd } from './shared.js';

interface Options {
  localPasswordFile?: string;
  newLocalPasswordFile?: string;
}

export function createChangeLocalPasswordCommand() {
  return new Command('change-local-password')
    .description('Change the local password of an encrypted storage directory on this device')
    .argument('<sd>', 'Storage directory ID or name')
    .option(
      '--local-password-file <path>',
      'Current local password file ("-" for stdin). Also: NOTECOVE_LOCAL_PASSWORD'
    )
    .option(
      '--new-local-password-file <path>',
      'New local password file. Also: NOTECOVE_NEW_LOCAL_PASSWORD, or a hidden prompt'
    )
    .action(async (ref: string, options: Options) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);
      try {
        const sd = await resolveSd(client, ref);
        const interactive = isInteractive();
        const oldPassword = await resolveSecret({
          label: 'current local password',
          file: options.localPasswordFile,
          fileOption: '--local-password-file',
          envVar: 'NOTECOVE_LOCAL_PASSWORD',
          interactive,
        });
        const newPassword = await resolveSecret({
          label: 'new local password',
          file: options.newLocalPasswordFile,
          fileOption: '--new-local-password-file',
          envVar: 'NOTECOVE_NEW_LOCAL_PASSWORD',
          interactive,
          confirm: true,
        });
        const { status } = await client.changeStorageDirLocalPassword(
          sd.id,
          oldPassword,
          newPassword
        );
        if (status === 'wrong-secret') throw new Error('Wrong current local password');
        if (status === 'not-password-mode') {
          throw new Error(
            `"${sd.name}" does not use a local password; see "sd unlock-mode ${sd.name} password"`
          );
        }
        console.log(chalk.green(`✓ Local password for "${sd.name}" changed`));
      } catch (err) {
        fail('Failed to change local password', err);
      }
    });
}

export const changeLocalPasswordCommand = createChangeLocalPasswordCommand();
