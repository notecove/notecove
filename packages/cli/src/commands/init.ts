import { Command } from 'commander';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  findNotecoveConfig,
  writeNotecoveConfig,
  getExplicitConfigPath,
} from '../config/notecove-file.js';
import { listInstances, isInstanceAlive } from '@notecove/shared/constants/instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
import { APIClient } from '../client/api-client.js';
import type { CLIAccessScope } from '../config/types.js';
import { resolveSecret } from '../utils/secret-input.js';
import chalk from 'chalk';

export function createInitCommand(): Command {
  return new Command('init')
    .description('Initialize CLI access for this directory')
    .requiredOption('--profile <id>', 'Profile ID to connect to')
    .option(
      '--global',
      'Write config to ~/.config/notecove/.notecove (for Claude Desktop extensions and global use)'
    )
    .option('--tasks-project <slug...>', 'Project slug prefix(es) to authorize (repeatable)')
    .option('--all-tasks', 'Authorize access to all projects')
    .option('--notes', 'Request access to notes (SD-scoped to authorized projects)')
    .option('--all-notes', 'Request access to all notes across all SDs')
    .option('--sd-admin', 'Request permission to create, rename, and remove storage directories')
    .option('--events', 'Request permission to subscribe to the SSE events stream')
    .option(
      '--token <token>',
      'Pre-shared auth token for a headless daemon (bypasses dialog approval)'
    )
    .option(
      '--token-file <path>',
      'Read the pre-shared auth token from a file (use "-" for stdin) instead of passing it on ' +
        'argv, where it would be visible to other processes via ps'
    )
    .option(
      '--sd <id...>',
      'Restrict notes access to specific storage directory ID(s) (repeatable, requires --notes)'
    )
    .option(
      '--folder <path...>',
      'Restrict notes access to specific folder(s) by path or ID (repeatable, requires --notes). ' +
        'Use "foo/bar" for nested paths, "/sdname/foo" to specify SD, or pass a folder ID directly.'
    )
    .action(
      async (options: {
        profile: string;
        global?: boolean;
        tasksProject?: string[];
        allTasks?: boolean;
        notes?: boolean;
        allNotes?: boolean;
        sdAdmin?: boolean;
        events?: boolean;
        sd?: string[];
        folder?: string[];
        token?: string;
        tokenFile?: string;
      }) => {
        const { profile: profileId } = options;
        const explicitConfigPath = getExplicitConfigPath();

        if (explicitConfigPath && options.global) {
          console.error(chalk.red('Error: cannot use --config and --global together'));
          process.exit(1);
        }

        const token = await resolveInitToken(options);
        validateInitOptions(options);

        // Build scope
        const scope: CLIAccessScope = {
          projects: options.allTasks
            ? { mode: 'all', allowedSlugs: [] }
            : { mode: 'allowlist', allowedSlugs: options.tasksProject ?? [] },
          storage: buildStorageAccess(options),
          sdAdmin: options.sdAdmin,
          events: options.events ? { subscribe: true } : undefined,
        };

        // Check for existing config — warn but proceed (re-init is allowed)
        try {
          const existing = findNotecoveConfig();
          if (existing) {
            console.log(
              chalk.yellow(`Existing config found at ${existing.path} — will be replaced.`)
            );
          }
        } catch {
          // Old format or invalid - will be overwritten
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

        // Display what's being requested
        const projectDesc = options.allTasks
          ? 'all projects'
          : options.tasksProject
            ? `project(s): ${options.tasksProject.join(', ')}`
            : 'no projects (notes only)';
        console.log(`\nRequesting access to ${projectDesc}...`);
        if (scope.storage.mode !== 'none') {
          console.log(chalk.dim(`  Notes access: ${describeStorageAccess(scope)}`));
        }
        if (scope.events?.subscribe) {
          console.log(chalk.dim('  Events: SSE stream subscription'));
        }
        console.log(chalk.dim('Please approve in the Notecove app.'));

        const client = new APIClient(instance.socketPath);
        let result: { approved: boolean; sharedSecret?: string; resolvedScope?: CLIAccessScope };

        try {
          result = await client.requestCLIAccess({
            projectSlugPrefix: options.allTasks ? '__ALL__' : (options.tasksProject?.[0] ?? ''),
            cwd: process.cwd(),
            scope,
            token,
          });
        } catch (error: unknown) {
          const errMsg = error instanceof Error ? error.message : String(error);
          // Check for validation errors (400) vs connection errors
          if (errMsg.includes('Request failed: 400')) {
            // Extract error from JSON response body: Request failed: 400 {"error":"..."}
            try {
              const jsonStart = errMsg.indexOf('{');
              if (jsonStart !== -1) {
                const body = JSON.parse(errMsg.substring(jsonStart)) as { error?: string };
                console.error(chalk.red(`\n${body.error ?? 'Unknown error'}`));
              } else {
                console.error(chalk.red(`\n${errMsg}`));
              }
            } catch {
              console.error(chalk.red(`\n${errMsg}`));
            }
            process.exit(1);
          }
          console.error(chalk.red('\nFailed to connect to Notecove app'));
          console.error(chalk.dim(errMsg));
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

        // Determine target directory
        let configDir: string;
        if (explicitConfigPath) {
          configDir = path.dirname(explicitConfigPath);
          fs.mkdirSync(configDir, { recursive: true });
        } else if (options.global) {
          configDir = path.join(os.homedir(), '.config', 'notecove');
          fs.mkdirSync(configDir, { recursive: true });
        } else {
          configDir = process.cwd();
        }

        // Write config - use resolvedScope from server if available (paths resolved to IDs)
        const finalScope = result.resolvedScope || scope;
        const configPath = writeNotecoveConfig(configDir, {
          version: 2,
          profileId,
          scope: finalScope,
          sharedSecret: result.sharedSecret,
        });

        console.log(chalk.green(`\n✓ CLI access configured!`));
        console.log(`  Config written to: ${configPath}`);
        console.log(`  Profile: ${profileId}`);
        console.log(`  Projects: ${projectDesc}`);
        if (scope.storage.mode !== 'none') {
          console.log(`  Notes: ${describeStorageAccess(scope)}`);
        }
        if (scope.events?.subscribe) {
          console.log(`  Events: SSE stream subscription`);
        }
        console.log(`\nYou can now use commands like:`);
        if (options.tasksProject || options.allTasks) {
          console.log(`  notecove task list`);
          console.log(`  notecove task create "My task"`);
        }
        if (scope.storage.mode !== 'none') {
          console.log(`  notecove note list`);
          console.log(`  notecove note create --content "Hello"`);
        }
        if (scope.events?.subscribe) {
          console.log(`  notecove events`);
        }
      }
    );
}

export const initCommand = createInitCommand();

/** Mutual-exclusion and precondition checks on init's CLI flags; exits the process on failure. */
function validateInitOptions(options: {
  tasksProject?: string[];
  allTasks?: boolean;
  notes?: boolean;
  allNotes?: boolean;
  sdAdmin?: boolean;
  events?: boolean;
  sd?: string[];
  folder?: string[];
}): void {
  if (options.tasksProject && options.allTasks) {
    console.error(chalk.red('Error: cannot use --tasks-project and --all-tasks together'));
    process.exit(1);
  }

  // Must request access to something
  if (
    !options.tasksProject &&
    !options.allTasks &&
    !options.notes &&
    !options.allNotes &&
    !options.sdAdmin &&
    !options.events
  ) {
    console.error(
      chalk.red(
        'Error: must specify at least one of --tasks-project, --all-tasks, --notes, --all-notes, --sd-admin, or --events'
      )
    );
    process.exit(1);
  }

  // --folder and --sd require --notes
  if (options.folder && !options.notes) {
    console.error(chalk.red('Error: --folder requires --notes'));
    process.exit(1);
  }

  if (options.sd && !options.notes) {
    console.error(chalk.red('Error: --sd requires --notes'));
    process.exit(1);
  }

  if (options.sd && options.folder) {
    console.error(chalk.red('Error: cannot use --sd and --folder together'));
    process.exit(1);
  }

  // --all-notes and --notes are mutually exclusive
  if (options.allNotes && options.notes) {
    console.error(chalk.red('Error: cannot use --notes and --all-notes together'));
    process.exit(1);
  }
}

/**
 * Resolves the pre-shared auth token from `--token` or `--token-file` (mutually exclusive);
 * exits the process on failure. Returns undefined when neither flag was passed (the normal
 * dialog-approval flow).
 */
async function resolveInitToken(options: {
  token?: string;
  tokenFile?: string;
}): Promise<string | undefined> {
  if (options.token && options.tokenFile) {
    console.error(chalk.red('Error: cannot use --token and --token-file together'));
    process.exit(1);
  }

  if (!options.tokenFile) {
    return options.token;
  }

  try {
    return await resolveSecret({
      label: 'token',
      file: options.tokenFile,
      fileOption: '--token-file',
    });
  } catch (error: unknown) {
    console.error(chalk.red(`Error: ${error instanceof Error ? error.message : String(error)}`));
    process.exit(1);
  }
}

function buildStorageAccess(options: {
  notes?: boolean;
  allNotes?: boolean;
  sd?: string[];
  folder?: string[];
}): CLIAccessScope['storage'] {
  if (options.allNotes) {
    return { mode: 'all' };
  }

  if (options.notes && options.folder) {
    return {
      mode: 'folder-scoped',
      folderAccess: {
        mode: 'allowlist',
        allowedFolderIds: options.folder,
        inheritSubfolders: true,
      },
    };
  }

  if (options.notes && options.sd) {
    return { mode: 'sd-scoped', allowedSdIds: options.sd };
  }

  if (options.notes) {
    return { mode: 'sd-scoped' };
  }

  return { mode: 'none' };
}

function describeStorageAccess(scope: CLIAccessScope): string {
  switch (scope.storage.mode) {
    case 'none':
      return 'none';
    case 'sd-scoped': {
      const sdIds = scope.storage.allowedSdIds;
      if (sdIds && sdIds.length > 0) {
        return `yes (${sdIds.length} SD${sdIds.length !== 1 ? 's' : ''})`;
      }
      return 'yes (project SD scoped)';
    }
    case 'folder-scoped': {
      const ids = scope.storage.folderAccess?.allowedFolderIds ?? [];
      return `folder-scoped (${ids.length} folder${ids.length !== 1 ? 's' : ''})`;
    }
    case 'all':
      return 'all SDs';
    default:
      return scope.storage.mode;
  }
}
