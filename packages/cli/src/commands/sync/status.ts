import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SyncStatusSchema } from '@notecove/shared/schemas';

function formatDate(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function createStatusCommand(): Command {
  return jsonSchemaOption(
    new Command('status')
      .description('Show nearby sync (MPC) status: trusted devices and pending updates')
      .option('--json', 'Output as JSON')
  ).action(async (options: { json?: boolean; jsonSchema?: boolean }) => {
    if (options.jsonSchema) {
      printJsonSchema(SyncStatusSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const status = await client.getSyncStatus();

      if (options.json) {
        printJson(SyncStatusSchema, status);
        return;
      }

      // Trusted peers section
      console.log(chalk.bold('Trusted Devices'));
      if (status.trustedPeers.length === 0) {
        console.log(chalk.dim('  No trusted devices.'));
      } else {
        for (const peer of status.trustedPeers) {
          console.log(
            `  ${chalk.bold(peer.deviceName)} ${chalk.dim(`(${peer.instanceId.slice(0, 8)}...)`)}`
          );
          console.log(chalk.dim(`    Approved: ${formatDate(peer.approvedAt)}`));
          if (peer.sharedSdKeys.length > 0) {
            console.log(chalk.dim(`    Shared SDs: ${peer.sharedSdKeys.join(', ')}`));
          }
        }
      }

      // Pending updates section
      console.log('');
      console.log(chalk.bold(`Pending Updates (${status.pendingUpdates.total} total)`));
      if (status.pendingUpdates.total === 0) {
        console.log(chalk.dim('  No pending updates.'));
      } else {
        for (const group of status.pendingUpdates.byItem) {
          console.log(
            `  ${chalk.cyan(group.itemType)} ${chalk.dim(group.itemId.slice(0, 12))}…  ${chalk.yellow(`${group.count} update${group.count !== 1 ? 's' : ''}`)}`
          );
          console.log(chalk.dim(`    Last received: ${formatDate(group.latestReceivedAt)}`));
          console.log(
            chalk.dim(`    From: ${group.senderInstanceIds.map((id) => id.slice(0, 8)).join(', ')}`)
          );
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to get sync status:'), message);
      process.exit(1);
    }
  });
}
