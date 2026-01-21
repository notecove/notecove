import { Command } from 'commander';
import {
  listInstances,
  isInstanceAlive,
} from '@notecove/shared/constants/instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
import chalk from 'chalk';

export const profilesCommand = new Command('profiles')
  .description('List available Notecove profiles')
  .action(async () => {
    const instances = await listInstances();

    // Filter to alive instances
    const alive = instances.filter((i: RunningInstanceInfo) => isInstanceAlive(i));

    if (alive.length === 0) {
      console.log(chalk.yellow('No Notecove instances are currently running.'));
      console.log('Start Notecove to use the CLI.');
      return;
    }

    console.log(chalk.bold('Available profiles:\n'));

    for (const instance of alive) {
      console.log(`  ${chalk.green(instance.profileId)}`);
      console.log(`    Name: ${instance.profileName}`);
      console.log(`    Version: ${instance.version}`);
      console.log('');
    }
  });
