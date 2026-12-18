import { Command } from 'commander';
import fs from 'fs/promises';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { ENCRYPTION_SCOPE_NOTICE } from '@notecove/shared';
import { resolveSecret } from '../../utils/secret-input.js';
import chalk from 'chalk';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SdBasicInfoSchema, SdEncryptedCreateResultSchema } from '@notecove/shared/schemas';

interface CreateSdOptions {
  path: string;
  json?: boolean;
  jsonSchema?: boolean;
  encrypted?: boolean;
  passphraseFile?: string;
  unlockMode?: 'passwordless' | 'password';
  localPasswordFile?: string;
  recoveryKeyFile?: string;
}

export function createCreateCommand() {
  return jsonSchemaOption(
    new Command('create')
      .description('Create a new storage directory')
      .argument('<name>', 'Name for the storage directory')
      .requiredOption('--path <path>', 'Path to the storage directory')
      .option('--json', 'Output as JSON')
      .option('--encrypted', 'Create an encrypted storage directory (beta)')
      .option(
        '--passphrase-file <path>',
        'Read the encryption passphrase from a file ("-" for stdin). Also: NOTECOVE_PASSPHRASE, or a hidden prompt'
      )
      .option(
        '--unlock-mode <mode>',
        'How this device unlocks the directory: passwordless (OS keychain) or password',
        'passwordless'
      )
      .option(
        '--local-password-file <path>',
        'Local password for password mode ("-" for stdin). Also: NOTECOVE_LOCAL_PASSWORD'
      )
      .option(
        '--recovery-key-file <path>',
        'Write the recovery key to this file instead of printing it'
      )
  ).action(async (name: string, options: CreateSdOptions) => {
    if (options.jsonSchema) {
      if (options.encrypted) {
        printJsonSchema(SdEncryptedCreateResultSchema);
      } else {
        printJsonSchema(SdBasicInfoSchema);
      }
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      if (options.encrypted) {
        await createEncrypted(client, name, options);
        return;
      }
      const sd = await client.createStorageDir({ name, path: options.path });

      if (options.json) {
        printJson(SdBasicInfoSchema, sd);
        return;
      }

      console.log(chalk.green(`✓ Storage directory created`));
      console.log(chalk.dim(`ID:   ${sd.id}`));
      console.log(chalk.bold(sd.name));
      console.log(chalk.dim(sd.path));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to create storage directory:'), message);
      process.exit(1);
    }
  });
}

async function createEncrypted(
  client: Awaited<ReturnType<typeof getClient>>,
  name: string,
  options: CreateSdOptions
): Promise<void> {
  const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY);
  const passphrase = await resolveSecret({
    label: 'passphrase',
    file: options.passphraseFile,
    envVar: 'NOTECOVE_PASSPHRASE',
    interactive,
    confirm: true,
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

  const sd = await client.createEncryptedStorageDir({
    name,
    path: options.path,
    passphrase,
    ...(mode === 'password' ? { mode, localPassword } : {}),
  });

  if (options.recoveryKeyFile) {
    await fs.writeFile(options.recoveryKeyFile, sd.recoveryKey + '\n', { mode: 0o600 });
  }

  if (options.json) {
    const { recoveryKey, ...rest } = sd;
    printJson(
      SdEncryptedCreateResultSchema,
      options.recoveryKeyFile ? rest : { ...rest, recoveryKey }
    );
    return;
  }

  console.log(chalk.green('✓ Encrypted storage directory created'));
  console.log(chalk.dim(`ID:   ${sd.id}`));
  console.log(chalk.bold(sd.name));
  console.log(chalk.dim(sd.path));
  if (options.recoveryKeyFile) {
    console.log(`Recovery key written to ${options.recoveryKeyFile}`);
  } else {
    console.log('');
    console.log(chalk.yellow('Recovery key (shown once - store it somewhere safe):'));
    console.log(sd.recoveryKey);
  }
  console.log('');
  console.log(chalk.yellow(ENCRYPTION_SCOPE_NOTICE));
}

export const createCommand = createCreateCommand();
