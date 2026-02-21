import { findNotecoveConfig, getConfigOrFail } from '../config/notecove-file.js';
import { APIClient } from '../client/api-client.js';
import type { NotecoveConfig } from '../config/types.js';
import { listInstances, isInstanceAlive } from '@notecove/shared/constants/instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
import chalk from 'chalk';

export async function getClient(config: NotecoveConfig): Promise<APIClient> {
  // Find running instance for this profile
  const instances = await listInstances();
  const instance = instances.find(
    (i: RunningInstanceInfo) => i.profileId === config.profileId && isInstanceAlive(i)
  );

  if (!instance) {
    console.error(
      chalk.red(`No running Notecove instance found for profile "${config.profileId}"`)
    );
    console.log('\nMake sure Notecove is running.');
    process.exit(1);
  }

  return new APIClient(instance.socketPath, config);
}

export { getConfigOrFail, findNotecoveConfig };

/**
 * Resolve the effective project slug prefix.
 * When the config has multi-project auth (mode 'all' or multiple slugs),
 * the --project flag is required. Exits with a clear error if not provided.
 */
export function getProjectSlug(config: NotecoveConfig, projectOption?: string): string {
  if (projectOption) {
    return projectOption;
  }

  const { scope } = config;
  const isMultiProject = scope.projects.mode === 'all' || scope.projects.allowedSlugs.length > 1;

  if (isMultiProject) {
    const availableSlugs =
      scope.projects.mode === 'all' ? '(all projects)' : scope.projects.allowedSlugs.join(', ');

    console.error(
      chalk.red(
        `Multiple projects authorized (${availableSlugs}). ` +
          `Use --project <slug> to specify which project.`
      )
    );
    process.exit(1);
  }

  return config.projectSlugPrefix;
}

// Re-export utilities
export * from './slug.js';
export * from './output.js';
