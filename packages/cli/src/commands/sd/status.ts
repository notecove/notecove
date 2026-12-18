import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { fail, resolveSd } from './shared.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SdEncryptionDetailsSchema, SdStatusOverviewSchema } from '@notecove/shared/schemas';

interface StatusOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

export function createStatusCommand() {
  return jsonSchemaOption(
    new Command('status')
      .description(
        'Show the lock state of encrypted storage directories (or one directory in detail)'
      )
      .argument('[sd]', 'Storage directory ID or name; shows unlock mode and key slots')
      .option('--json', 'Output as JSON')
  ).action(async (ref: string | undefined, options: StatusOptions) => {
    if (options.jsonSchema) {
      if (ref) {
        printJsonSchema(SdEncryptionDetailsSchema);
      } else {
        printJsonSchema(SdStatusOverviewSchema);
      }
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);
    try {
      if (ref) {
        const sd = await resolveSd(client, ref);
        const details = await client.getStorageDirEncryption(sd.id);
        if (options.json) {
          printJson(SdEncryptionDetailsSchema, details);
          return;
        }
        console.log(chalk.bold(details.name), chalk.dim(details.sdId));
        console.log(
          `State:       ${details.locked ? chalk.yellow('locked') : chalk.green('unlocked')}`
        );
        console.log(
          `Unlock mode: ${details.mode === 'password' ? 'asks for a password' : details.mode === 'passwordless' ? 'automatic (system keychain)' : 'unknown'}`
        );
        console.log('Key slots:');
        for (const slot of details.slots) {
          console.log(
            `  ${slot.slotId}  ${slot.kind === 'recovery' ? 'recovery key' : 'passphrase'}  ${chalk.dim(new Date(slot.createdAt).toISOString().slice(0, 10))}`
          );
        }
        return;
      }

      const [encrypted, frozen] = await Promise.all([
        client.getStorageDirLockStates(),
        client.getMigratedStorageDirs(),
      ]);
      if (options.json) {
        printJson(SdStatusOverviewSchema, { encrypted, frozen });
        return;
      }
      if (encrypted.length === 0) console.log(chalk.dim('No encrypted storage directories'));
      for (const sd of encrypted) {
        const state = sd.locked ? chalk.yellow('locked') : chalk.green('unlocked');
        const mode = sd.mode === 'password' ? 'password' : sd.mode ? 'automatic' : '-';
        console.log(`${chalk.bold(sd.name)}  ${state}  ${chalk.dim(`${mode}  ${sd.sdId}`)}`);
      }
      for (const sd of frozen) {
        console.log(
          chalk.yellow(
            `${sd.name} is frozen: it was ${sd.direction === 'encrypt' ? 'encrypted' : 'decrypted'} into ${sd.targetSdId}. Attach that one, or run "sd unfreeze ${sd.sdId}" to edit this one again.`
          )
        );
      }
    } catch (err) {
      fail('Failed to get status', err);
    }
  });
}

export const statusCommand = createStatusCommand();
