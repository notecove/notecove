import { Command } from 'commander';
import chalk from 'chalk';
import { ENCRYPTION_SCOPE_NOTICE } from '@notecove/shared';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { resolveSecret } from '../../utils/secret-input.js';
import { fail, isInteractive, resolveSd, withConversionProgress } from './shared.js';

interface EncryptOptions {
  path: string;
  passphraseFile?: string;
  unlockMode?: string;
  localPasswordFile?: string;
}

export function createEncryptCommand() {
  return new Command('encrypt')
    .description(
      'Encrypt a storage directory by copying it into a new encrypted one (the original is frozen) (beta)'
    )
    .argument('<sd>', 'Storage directory ID or name')
    .argument('<name>', 'Name for the new encrypted storage directory')
    .requiredOption('--path <dir>', 'Where to create the encrypted copy')
    .option(
      '--passphrase-file <path>',
      'File holding the new passphrase ("-" for stdin). Also: NOTECOVE_PASSPHRASE, or a hidden prompt'
    )
    .option(
      '--unlock-mode <mode>',
      'passwordless (default; key kept in the system keychain) or password'
    )
    .option(
      '--local-password-file <path>',
      'With --unlock-mode password: the local password. Also: NOTECOVE_LOCAL_PASSWORD'
    )
    .action(async (ref: string, name: string, options: EncryptOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);
      try {
        if (options.unlockMode && !['passwordless', 'password'].includes(options.unlockMode)) {
          throw new Error('--unlock-mode must be "passwordless" or "password"');
        }
        const sd = await resolveSd(client, ref);
        const interactive = isInteractive();
        const passphrase = await resolveSecret({
          label: 'passphrase',
          file: options.passphraseFile,
          envVar: 'NOTECOVE_PASSPHRASE',
          interactive,
          confirm: true,
        });
        const password = options.unlockMode === 'password';
        const localPassword = password
          ? await resolveSecret({
              label: 'local password',
              file: options.localPasswordFile,
              fileOption: '--local-password-file',
              envVar: 'NOTECOVE_LOCAL_PASSWORD',
              interactive,
              confirm: true,
            })
          : undefined;
        const result = await withConversionProgress(client, sd.id, 'Encrypting', () =>
          client.encryptStorageDir(sd.id, {
            targetPath: options.path,
            name,
            passphrase,
            ...(password ? { mode: 'password' as const, localPassword } : {}),
          })
        );
        console.log(chalk.green(`✓ Encrypted "${sd.name}" into "${name}" (${result.newSdId})`));
        console.log(chalk.bold('Recovery key (store it somewhere safe; it is shown only once):'));
        console.log(result.recoveryKey);
        console.log(chalk.yellow(ENCRYPTION_SCOPE_NOTICE));
        console.log(
          chalk.dim(`"${sd.name}" is now frozen. "sd unfreeze" makes it editable again.`)
        );
      } catch (err) {
        fail('Failed to encrypt', err);
      }
    });
}

interface DecryptOptions {
  path: string;
}

export function createDecryptCommand() {
  return new Command('decrypt')
    .description(
      'Decrypt an unlocked storage directory by copying it into a new plain one (the original is frozen) (beta)'
    )
    .argument('<sd>', 'Storage directory ID or name')
    .argument('<name>', 'Name for the new decrypted storage directory')
    .requiredOption('--path <dir>', 'Where to create the decrypted copy')
    .action(async (ref: string, name: string, options: DecryptOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);
      try {
        const sd = await resolveSd(client, ref);
        const result = await withConversionProgress(client, sd.id, 'Decrypting', () =>
          client.decryptStorageDir(sd.id, { targetPath: options.path, name })
        );
        console.log(chalk.green(`✓ Decrypted "${sd.name}" into "${name}" (${result.newSdId})`));
        console.log(
          chalk.dim(`"${sd.name}" is now frozen. "sd unfreeze" makes it editable again.`)
        );
      } catch (err) {
        fail('Failed to decrypt', err);
      }
    });
}

export const encryptCommand = createEncryptCommand();
export const decryptCommand = createDecryptCommand();
