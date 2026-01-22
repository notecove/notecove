import { Command } from 'commander';
import { findNotecoveConfig, writeNotecoveConfig } from '../config/notecove-file.js';
import { listInstances, isInstanceAlive } from '@notecove/shared/constants/instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
import { APIClient } from '../client/api-client.js';
import chalk from 'chalk';

export const initCommand = new Command('init')
  .description('Initialize CLI access for this directory')
  .requiredOption('--profile <id>', 'Profile ID to connect to')
  .requiredOption('--project <slug>', 'Project slug prefix (e.g., PROJ for PROJ-123)')
  .action(async (options: { profile: string; project: string }) => {
    const { profile: profileId, project: projectSlug } = options;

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
      console.error(chalk.red(`No running Notecove instance found for profile "${profileId}"`));
      console.log('\nTo see available profiles: notecove profiles');
      process.exit(1);
    }

    console.log(chalk.green(`Found running instance: ${instance.profileName}`));
    console.log(chalk.dim(`  Version: ${instance.version}`));
    console.log(chalk.dim(`  Socket: ${instance.socketPath}`));

    // Send auth request to app
    console.log(`\nRequesting access to project "${projectSlug}"...`);
    console.log(chalk.dim('Please approve in the Notecove app.'));

    const client = new APIClient(instance.socketPath);
    let result: { approved: boolean; sharedSecret?: string };

    try {
      result = await client.requestCLIAccess({
        projectSlugPrefix: projectSlug,
        cwd: process.cwd(),
      });
    } catch (error: unknown) {
      console.error(chalk.red('\nFailed to connect to Notecove app'));
      console.error(
        chalk.dim(error instanceof Error ? error.message : String(error))
      );
      process.exit(1);
    }

    if (!result.approved) {
      console.error(chalk.red('\nAccess denied.'));
      console.log('The request was rejected in the Notecove app.');
      process.exit(1);
    }

    if (!result.sharedSecret) {
      console.error(chalk.red('\nNo shared secret received from app'));
      process.exit(1);
    }

    // Write config
    const configPath = writeNotecoveConfig(process.cwd(), {
      profileId,
      projectSlugPrefix: projectSlug,
      sharedSecret: result.sharedSecret,
    });

    console.log(chalk.green(`\n✓ CLI access configured!`));
    console.log(`  Config written to: ${configPath}`);
    console.log(`  Profile: ${profileId}`);
    console.log(`  Project: ${projectSlug}`);
    console.log(`\nYou can now use commands like:`);
    console.log(`  notecove task list`);
    console.log(`  notecove task create "My task"`);
  });
