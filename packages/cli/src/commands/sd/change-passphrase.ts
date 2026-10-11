import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { resolveSecret } from '../../utils/secret-input.js';
import { fail, isInteractive, resolveSd } from './shared.js';

interface Options {
  passphraseFile?: string;
  newPassphraseFile?: string;
}

export function createChangePassphraseCommand() {
  return new Command('change-passphrase')
    .description("Change an encrypted storage directory's passphrase (synced to all devices)")
    .argument('<sd>', 'Storage directory ID or name')
    .option(
      '--passphrase-file <path>',
      'Current passphrase file ("-" for stdin). Also: NOTECOVE_PASSPHRASE'
    )
    .option(
      '--new-passphrase-file <path>',
      'New passphrase file. Also: NOTECOVE_NEW_PASSPHRASE, or a hidden prompt'
    )
    .action(async (ref: string, options: Options) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);
      try {
        const sd = await resolveSd(client, ref);
        const interactive = isInteractive();
        const oldPassphrase = await resolveSecret({
          label: 'current passphrase',
          file: options.passphraseFile,
          envVar: 'NOTECOVE_PASSPHRASE',
          interactive,
        });
        const newPassphrase = await resolveSecret({
          label: 'new passphrase',
          file: options.newPassphraseFile,
          fileOption: '--new-passphrase-file',
          envVar: 'NOTECOVE_NEW_PASSPHRASE',
          interactive,
          confirm: true,
        });
        const { status } = await client.changeStorageDirPassphrase(
          sd.id,
          oldPassphrase,
          newPassphrase
        );
        if (status === 'wrong-secret') throw new Error('Wrong current passphrase');
        if (status === 'not-synced') {
          throw new Error('Encryption keys have not synced to this folder yet; try again shortly');
        }
        console.log(chalk.green(`✓ Passphrase for "${sd.name}" changed`));
      } catch (err) {
        fail('Failed to change passphrase', err);
      }
    });
}

export const changePassphraseCommand = createChangePassphraseCommand();
