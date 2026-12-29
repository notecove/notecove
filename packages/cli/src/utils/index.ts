import { getConfigOrFail } from '../config/notecove-file.js';
import { APIClient } from '../client/api-client.js';
import { getEffectiveTimeoutMs } from '../config/timeout.js';
import type { NotecoveConfig } from '../config/types.js';
import { listInstances, isInstanceAlive } from '@notecove/shared/constants/instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
import { parseTaskSlug } from '@notecove/shared';
import chalk from 'chalk';
import os from 'os';

/** Expand a leading ~/ to the user's home directory.
 * Node.js does not expand ~ in socket paths — registry entries from `notecove serve`
 * store ~/... paths that must be resolved before passing to net.connect. */
export function expandSocketPath(socketPath: string): string {
  if (socketPath.startsWith('~/')) {
    return os.homedir() + socketPath.slice(1);
  }
  return socketPath;
}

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

  return new APIClient(expandSocketPath(instance.socketPath), config, getEffectiveTimeoutMs());
}

export { getConfigOrFail };

/**
 * Resolve the effective project slug prefix.
 * When the config has multi-project auth (mode 'all' or multiple slugs),
 * the --project flag is required — unless the project can be inferred from
 * a task slug argument (e.g., "NOTE-abc" implies project "NOTE").
 */
export function getProjectSlug(
  config: NotecoveConfig,
  projectOption?: string,
  slugHint?: string
): string {
  if (projectOption) {
    return projectOption;
  }

  const { scope } = config;
  const isMultiProject = scope.projects.mode === 'all' || scope.projects.allowedSlugs.length > 1;

  if (isMultiProject) {
    // Try to extract project prefix from slug hint
    if (slugHint) {
      const parsed = parseTaskSlug(slugHint);
      if (parsed) {
        const extractedPrefix = parsed.projectSlugPrefix; // already lowercased

        if (scope.projects.mode === 'all') {
          // Any project is valid — use the original casing from the slug
          return slugHint.split('-')[0];
        }

        // Check if extracted prefix matches an allowed slug (case-insensitive)
        const match = scope.projects.allowedSlugs.find((s) => s.toLowerCase() === extractedPrefix);
        if (match) {
          return match;
        }
      } else {
        // Not slug-shaped at all (no "PROJECT-" prefix) — this is a bare task ID
        // (full ID, colon-embedded ID, or a lookup that will simply 404 downstream).
        // --project is never consulted once past this gate (auth is enforced
        // server-side), so it's safe to skip the requirement entirely.
        return '';
      }
    }

    const availableSlugs =
      scope.projects.mode === 'all' ? 'all projects' : scope.projects.allowedSlugs.join(', ');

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
