import { Command } from 'commander';
import { findNotecoveConfig } from '../config/notecove-file.js';
import { listInstances, isInstanceAlive } from '@notecove/shared/constants/instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
import { APIClient } from '../client/api-client.js';
import { debugResolveSlugCommand } from './debug-resolve-slug.js';
import chalk from 'chalk';
import fs from 'fs';

export const debugCommand = new Command('debug')
  .description('Show CLI connection and authentication status')
  .addCommand(debugResolveSlugCommand)
  .action(async () => {
    console.log(chalk.bold('Notecove CLI Debug Information\n'));

    // 1. Check for config file
    console.log(chalk.bold('Configuration'));
    const configResult = findNotecoveConfig();

    if (!configResult) {
      console.log(chalk.red('  ✗ No .notecove config file found'));
      console.log(chalk.dim('    Run: notecove init --profile <id> --tasks-project <slug>'));
      console.log();
      console.log(chalk.bold('Available Profiles'));
      await showAvailableProfiles();
      return;
    }

    console.log(chalk.green('  ✓ Config file found'));
    console.log(chalk.dim(`    Path: ${configResult.path}`));
    console.log(chalk.dim(`    Profile ID: ${configResult.config.profileId}`));

    // Show scope details
    const { scope } = configResult.config;
    if (scope.projects.mode === 'all') {
      console.log(chalk.dim(`    Projects: all`));
    } else {
      console.log(chalk.dim(`    Projects: ${scope.projects.allowedSlugs.join(', ')}`));
    }
    if (scope.storage.mode !== 'none') {
      console.log(chalk.dim(`    Notes access: ${scope.storage.mode}`));
      if (scope.storage.allowedSdIds) {
        console.log(chalk.dim(`    SDs: ${scope.storage.allowedSdIds.join(', ')}`));
      }
      if (scope.storage.folderAccess) {
        console.log(
          chalk.dim(`    Folders: ${scope.storage.folderAccess.allowedFolderIds.join(', ')}`)
        );
      }
    } else {
      console.log(chalk.dim(`    Notes access: none`));
    }
    if (scope.events?.subscribe) {
      console.log(chalk.dim(`    Events access: subscribe`));
    } else {
      console.log(chalk.dim(`    Events access: none (run: notecove init --events)`));
    }

    // Check file permissions
    try {
      const stats = fs.statSync(configResult.path);
      const mode = (stats.mode & 0o777).toString(8);
      if (mode === '600' || mode === '400') {
        console.log(chalk.green(`    Permissions: ${mode} (secure)`));
      } else {
        console.log(chalk.yellow(`    Permissions: ${mode} (should be 600 for security)`));
      }
    } catch {
      console.log(chalk.dim('    Permissions: (unable to check)'));
    }

    console.log();

    // 2. Check for running instance
    console.log(chalk.bold('Connection Status'));
    const instances = await listInstances();
    const instance = instances.find(
      (i: RunningInstanceInfo) =>
        i.profileId === configResult.config.profileId && isInstanceAlive(i)
    );

    if (!instance) {
      console.log(
        chalk.red(`  ✗ No running instance for profile "${configResult.config.profileId}"`)
      );
      console.log(chalk.dim('    Make sure Notecove is running'));
      console.log();
      console.log(chalk.bold('Available Profiles'));
      await showAvailableProfiles();
      return;
    }

    console.log(chalk.green(`  ✓ Instance found: ${instance.profileName}`));
    console.log(chalk.dim(`    Instance ID: ${instance.instanceId.substring(0, 8)}...`));
    console.log(chalk.dim(`    Socket: ${instance.socketPath}`));
    console.log(chalk.dim(`    Version: ${instance.version}`));
    console.log(chalk.dim(`    PID: ${instance.pid}`));

    const uptime = Date.now() - instance.startedAt;
    const uptimeMin = Math.floor(uptime / 1000 / 60);
    const uptimeHours = Math.floor(uptimeMin / 60);
    const uptimeStr =
      uptimeHours > 0
        ? `${uptimeHours}h ${uptimeMin % 60}m`
        : uptimeMin > 0
          ? `${uptimeMin}m`
          : '<1m';
    console.log(chalk.dim(`    Uptime: ${uptimeStr}`));

    console.log();

    // 3. Test connection
    console.log(chalk.bold('Authentication'));
    const client = new APIClient(instance.socketPath, configResult.config);

    try {
      const health = await client.healthCheck();

      if (health.status === 'ok') {
        console.log(chalk.green('  ✓ Auth token is valid'));
        console.log(chalk.dim('    Successfully connected to CLI server'));
      } else {
        console.log(chalk.yellow(`  ? Unexpected health status: ${health.status}`));
      }
    } catch (error: unknown) {
      console.log(chalk.red('  ✗ Connection failed'));
      const errMsg = error instanceof Error ? error.message : String(error);

      if (errMsg.includes('401') || errMsg.includes('Unauthorized')) {
        console.log(chalk.dim('    Auth token is invalid or expired'));
        console.log(chalk.dim('    Run: notecove init --profile <id> --tasks-project <slug>'));
      } else if (errMsg.includes('ENOENT') || errMsg.includes('ECONNREFUSED')) {
        console.log(chalk.dim('    Socket not found or connection refused'));
        console.log(chalk.dim('    Instance may have restarted - run init again'));
      } else {
        console.log(chalk.dim(`    Error: ${errMsg}`));
      }
    }

    console.log();

    // 4. Show all running instances
    console.log(chalk.bold('All Running Instances'));
    if (instances.length === 0) {
      console.log(chalk.dim('  No running instances found'));
    } else {
      for (const inst of instances) {
        const isCurrent = inst.instanceId === instance?.instanceId;
        const alive = isInstanceAlive(inst);

        const marker = isCurrent ? chalk.green('→') : ' ';
        const status = alive ? chalk.green('✓') : chalk.red('✗');

        console.log(
          `${marker} ${status} ${inst.profileName} ${chalk.dim(`(${inst.profileId.substring(0, 8)}...)`)}`
        );
        if (!alive) {
          console.log(chalk.dim(`     Process ${inst.pid} not running (stale)`));
        }
      }
    }
  });

async function showAvailableProfiles() {
  const instances = await listInstances();
  const aliveInstances = instances.filter((i: RunningInstanceInfo) => isInstanceAlive(i));

  if (aliveInstances.length === 0) {
    console.log(chalk.dim('  No running instances found'));
    console.log(chalk.dim('  Start Notecove to see available profiles'));
    return;
  }

  for (const inst of aliveInstances) {
    console.log(
      `  ${chalk.cyan(inst.profileId.substring(0, 8))}... ${inst.profileName} ${chalk.dim(`(v${inst.version})`)}`
    );
  }
}
