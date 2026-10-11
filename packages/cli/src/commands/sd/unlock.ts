import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { resolveSecret } from '../../utils/secret-input.js';
import { fail, isInteractive, resolveSd } from './shared.js';

interface UnlockOptions {
  passphraseFile?: string;
  recoveryKeyFile?: string;
  localPasswordFile?: string;
  unlockMode?: 'passwordless' | 'password';
  newLocalPasswordFile?: string;
}

/** Why a passphrase/recovery key may be what the caller actually wants for a password-mode SD */
function passwordModeHint(name: string): string {
  return `"${name}" asks for a local password on this device. If you meant to unlock with the passphrase or recovery key (for example because "sd lock" made this device forget its key, or this is a new device), pass --passphrase-file or --recovery-key-file together with --unlock-mode (and a new local password for password mode)`;
}

export function createUnlockCommand() {
  return new Command('unlock')
    .description('Unlock an encrypted storage directory')
    .argument('<sd>', 'Storage directory ID or name')
    .option(
      '--passphrase-file <path>',
      'Passphrase file ("-" for stdin). Also: NOTECOVE_PASSPHRASE, or a hidden prompt'
    )
    .option('--recovery-key-file <path>', 'Unlock with the recovery key in this file instead')
    .option(
      '--local-password-file <path>',
      'Local password for a directory that asks for one on this device. Also: NOTECOVE_LOCAL_PASSWORD'
    )
    .option(
      '--unlock-mode <mode>',
      'When this device has no saved key: how it should unlock from now on (passwordless or password)'
    )
    .option(
      '--new-local-password-file <path>',
      'With --unlock-mode password: the local password to set. Also: NOTECOVE_NEW_LOCAL_PASSWORD'
    )
    .action(async (ref: string, options: UnlockOptions) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);
      try {
        const sd = await resolveSd(client, ref);
        const state = (await client.getStorageDirLockStates()).find((s) => s.sdId === sd.id);
        if (!state) throw new Error(`"${sd.name}" is not an encrypted storage directory`);
        if (!state.locked) {
          console.log(chalk.dim(`"${sd.name}" is already unlocked`));
          return;
        }

        const interactive = isInteractive();
        const useRecovery = Boolean(options.recoveryKeyFile);
        const useLocal =
          !useRecovery && !options.passphraseFile && state.mode === 'password'
            ? true
            : Boolean(options.localPasswordFile);
        const input = useLocal
          ? {
              localPassword: await resolveSecret({
                label: 'local password',
                file: options.localPasswordFile,
                fileOption: '--local-password-file',
                envVar: 'NOTECOVE_LOCAL_PASSWORD',
                interactive,
              }).catch((e: unknown) => {
                throw new Error(
                  `${e instanceof Error ? e.message : String(e)}. ${passwordModeHint(sd.name)}`
                );
              }),
            }
          : useRecovery
            ? {
                recoveryKey: await resolveSecret({
                  label: 'recovery key',
                  file: options.recoveryKeyFile,
                  fileOption: '--recovery-key-file',
                  envVar: 'NOTECOVE_RECOVERY_KEY',
                  interactive,
                }),
              }
            : {
                passphrase: await resolveSecret({
                  label: 'passphrase',
                  file: options.passphraseFile,
                  envVar: 'NOTECOVE_PASSPHRASE',
                  interactive,
                }),
              };

        const newLocalPassword =
          options.unlockMode === 'password'
            ? await resolveSecret({
                label: 'new local password',
                file: options.newLocalPasswordFile,
                fileOption: '--new-local-password-file',
                envVar: 'NOTECOVE_NEW_LOCAL_PASSWORD',
                interactive,
                confirm: true,
              })
            : undefined;

        const result = await client.unlockStorageDir(sd.id, input, {
          ...(options.unlockMode ? { mode: options.unlockMode } : {}),
          ...(newLocalPassword ? { newLocalPassword } : {}),
        });
        if (result.status !== 'unlocked') {
          const reasons = {
            'wrong-secret': `Wrong passphrase, recovery key or password${useLocal ? `. ${passwordModeHint(sd.name)}` : ''}`,
            'not-synced': 'Encryption keys have not synced to this folder yet; try again shortly',
            'local-password-required':
              'This device has no saved key; unlock with the passphrase and --unlock-mode password (plus a new local password), or --unlock-mode passwordless',
            'no-cached-key':
              'This device has no saved key; unlock with the passphrase or recovery key instead',
          };
          throw new Error(reasons[result.status]);
        }
        console.log(chalk.green(`✓ "${sd.name}" unlocked`));
      } catch (err) {
        fail('Failed to unlock', err);
      }
    });
}

export const unlockCommand = createUnlockCommand();
