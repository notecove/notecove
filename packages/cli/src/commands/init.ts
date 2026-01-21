import { Command } from 'commander';
import { findNotecoveConfig, writeNotecoveConfig } from '../config/notecove-file.js';
import {
  listInstances,
  isInstanceAlive,
} from '@notecove/shared/constants/instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
import chalk from 'chalk';

export const initCommand = new Command('init')
  .description('Initialize CLI access for this directory')
  .requiredOption('--profile <id>', 'Profile ID to connect to')
  .requiredOption('--project <slug>', 'Project slug prefix (e.g., PROJ for PROJ-123)')
  .requiredOption(
    '--secret <secret>',
    'Shared secret for authentication (temporary; auth flow in section 5.5)'
  )
  .action(async (options: { profile: string; project: string; secret: string }) => {
    const { profile: profileId, project: projectSlug, secret: sharedSecret } = options;

    // Check if already configured
    const existing = findNotecoveConfig();
    if (existing) {
      console.log(chalk.yellow(`Already configured at ${existing.path}`));
      console.log('Delete the file to reconfigure.');
      return;
    }

    // Find running instance for this profile
    const instances = await listInstances();
    const instance = instances.find(
      (i: RunningInstanceInfo) => i.profileId === profileId && isInstanceAlive(i)
    );

    if (!instance) {
      console.error(
        chalk.red(`No running Notecove instance found for profile "${profileId}"`)
      );
      console.log('\nTo see available profiles: notecove profiles');
      process.exit(1);
    }

    console.log(chalk.green(`Found running instance: ${instance.profileName}`));
    console.log(chalk.dim(`  Version: ${instance.version}`));
    console.log(chalk.dim(`  Socket: ${instance.socketPath}`));

    // Write config
    // TODO: In sections 5.5-5.6, this will send an auth request to the app
    // and wait for approval before writing the config
    const configPath = writeNotecoveConfig(process.cwd(), {
      profileId,
      projectSlugPrefix: projectSlug,
      sharedSecret,
    });

    console.log(chalk.green(`\n✓ CLI access configured!`));
    console.log(`  Config written to: ${configPath}`);
    console.log(`  Profile: ${profileId}`);
    console.log(`  Project: ${projectSlug}`);
    console.log(`\nYou can now use commands like:`);
    console.log(`  notecove task list`);
    console.log(`  notecove task create "My task"`);
    console.log(
      chalk.dim(
        '\nNote: Full auth approval flow will be implemented in Phase 5 sections 5.5-5.6'
      )
    );
  });
