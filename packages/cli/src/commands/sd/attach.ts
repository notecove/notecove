import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { resolveSecret } from '../../utils/secret-input.js';
import chalk from 'chalk';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SdAttachResultSchema } from '@notecove/shared/schemas';

interface AttachSdOptions {
  path: string;
  json?: boolean;
  jsonSchema?: boolean;
  passphraseFile?: string;
  recoveryKeyFile?: string;
  unlockMode?: 'passwordless' | 'password';
  localPasswordFile?: string;
}

export function createAttachCommand() {
  return jsonSchemaOption(
    new Command('attach')
      .description('Add an existing storage directory (plain or encrypted) to this profile')
      .argument('<name>', 'Name for the storage directory')
      .requiredOption('--path <path>', 'Path to the existing storage directory')
      .option('--json', 'Output as JSON')
      .option(
        '--passphrase-file <path>',
        'Encrypted: read the passphrase from a file ("-" for stdin). Also: NOTECOVE_PASSPHRASE, or a hidden prompt'
      )
      .option(
        '--recovery-key-file <path>',
        'Encrypted: unlock with the recovery key in this file instead of the passphrase'
      )
      .option(
        '--unlock-mode <mode>',
        'Encrypted: how this device unlocks the directory: passwordless (OS keychain) or password',
        'passwordless'
      )
      .option(
        '--local-password-file <path>',
        'Encrypted, password mode: local password ("-" for stdin). Also: NOTECOVE_LOCAL_PASSWORD'
      )
  ).action(async (name: string, options: AttachSdOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(SdAttachResultSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const info = await client.inspectStorageDirPath(options.path);
      if (info.isSd && !info.encrypted) {
        const sd = await client.createStorageDir({ name, path: options.path });
        print(options, sd, chalk.green('✓ Storage directory added'));
        return;
      }
      if (info.isSd && !info.keysPresent) {
        throw new Error('Encryption keys have not synced to this folder yet; try again shortly');
      }
      if (!info.isSd) {
        throw new Error('That folder is not a NoteCove storage directory');
      }

      const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY);
      const useRecovery = Boolean(options.recoveryKeyFile);
      const secret = await resolveSecret({
        label: useRecovery ? 'recovery key' : 'passphrase',
        file: useRecovery ? options.recoveryKeyFile : options.passphraseFile,
        envVar: useRecovery ? 'NOTECOVE_RECOVERY_KEY' : 'NOTECOVE_PASSPHRASE',
        interactive,
      });
      const mode = options.unlockMode ?? 'passwordless';
      const localPassword =
        mode === 'password'
          ? await resolveSecret({
              label: 'local password',
              file: options.localPasswordFile,
              envVar: 'NOTECOVE_LOCAL_PASSWORD',
              interactive,
              confirm: true,
            })
          : undefined;

      const result = await client.attachEncryptedStorageDir({
        name,
        path: options.path,
        ...(useRecovery ? { recoveryKey: secret } : { passphrase: secret }),
        ...(mode === 'password' ? { mode, localPassword } : {}),
      });
      if (result.status !== 'attached') {
        const reasons = {
          'wrong-secret': `Wrong ${useRecovery ? 'recovery key' : 'passphrase'}`,
          'not-synced': 'Encryption keys have not synced to this folder yet; try again shortly',
          'local-password-required': 'A local password is required (use --unlock-mode password)',
        };
        throw new Error(reasons[result.status]);
      }
      print(
        options,
        { id: result.id, name: result.name, path: result.path, mode: result.mode },
        chalk.green('✓ Encrypted storage directory added')
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to add storage directory:'), message);
      process.exit(1);
    }
  });
}

function print(
  options: AttachSdOptions,
  sd: { id: string; name: string; path: string; mode?: string },
  heading: string
): void {
  if (options.json) {
    printJson(
      SdAttachResultSchema,
      sd.mode
        ? { id: sd.id, name: sd.name, path: sd.path, mode: sd.mode }
        : { id: sd.id, name: sd.name, path: sd.path }
    );
    return;
  }
  console.log(heading);
  console.log(chalk.dim(`ID:   ${sd.id}`));
  console.log(chalk.bold(sd.name));
  console.log(chalk.dim(sd.path));
}

export const attachCommand = createAttachCommand();
