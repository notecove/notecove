/**
 * `notecove install-headless --ssh user@host` — install the headless NoteCove daemon
 * (a self-contained Node SEA bundle, no system Node/Electron needed on the remote) as a
 * user-level service (systemd on Linux, launchd on macOS) on a remote host.
 *
 * Resolves/builds the release locally, ships it, and manages the remote service
 * lifecycle via `installHeadlessOnRemote`, which also symlinks the already-deployed
 * `notecove` CLI binary into `~/.local/bin` as a convenience, so `notecove link --ssh
 * host` works afterward without a separate manual step.
 */
import { Command } from 'commander';
import chalk from 'chalk';
import { posix } from 'path';
import {
  HEADLESS_CLI_AUTH_TOKEN_FILENAME,
  formatHeadlessCliAuthInstructions,
} from '@notecove/shared/constants/paths';
import { parseSSHOpts } from './serve.js';
import { installHeadlessOnRemote } from '../headless-install/orchestrate.js';

export { findRepoRoot } from '../lib/find-repo-root.js';
import { findRepoRoot } from '../lib/find-repo-root.js';

export const installHeadlessCommand = new Command('install-headless')
  .description('Install the headless NoteCove daemon as a user-level service on a remote host')
  .requiredOption('--ssh <user@host>', 'Remote host to install the headless daemon on')
  .option('--ssh-opts <opts>', 'Extra SSH options (e.g. "-i ~/.ssh/mykey -p 2222")')
  .option('--profile <name>', 'Profile name for the daemon to use (default: "default")')
  .option(
    '--profile-id <id>',
    'Target an existing profile by id instead of by name (errors if not found; ' +
      'mutually exclusive with --profile)'
  )
  .option(
    '--binary <dir-or-tarball>',
    'Ship this pre-built release dir or .tar.gz as-is, skipping build-on-demand resolution'
  )
  .action(
    async (options: {
      ssh: string;
      sshOpts?: string;
      profile?: string;
      profileId?: string;
      binary?: string;
    }) => {
      try {
        if (options.profile !== undefined && options.profileId !== undefined) {
          console.error(chalk.red('Error: --profile and --profile-id cannot be used together'));
          process.exit(1);
          return;
        }
        const extraSSHOpts = parseSSHOpts(options.sshOpts);
        // No monorepo checkout above us (e.g. an installed end-user CLI) is not fatal —
        // installHeadlessOnRemote falls back to downloading a published release. Only
        // swallow findRepoRoot's own "not found" error, not an unrelated failure.
        let repoRoot: string | null;
        try {
          repoRoot = findRepoRoot();
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('Cannot locate repo root')) {
            repoRoot = null;
          } else {
            throw err;
          }
        }
        console.log(chalk.dim(`Installing headless daemon on ${options.ssh}…`));
        const result = await installHeadlessOnRemote({
          sshHost: options.ssh,
          extraSSHOpts,
          repoRoot,
          profile: options.profileId !== undefined ? undefined : (options.profile ?? 'default'),
          profileId: options.profileId,
          binaryPath: options.binary,
        });

        console.log(
          chalk.green(
            `✓ headless daemon ${result.version} running on ${options.ssh} ` +
              `(${result.platform.platform}/${result.platform.arch})`
          )
        );
        console.log(chalk.dim(`  binary:   ${result.remoteBinaryPath}`));
        console.log(chalk.dim(`  data dir: ${result.remoteDataDir}`));
        console.log(
          chalk.dim(`Next: run "notecove link --ssh ${options.ssh}" to connect an SD to it.`)
        );
        const remoteAuthTokenPath = posix.join(
          result.remoteDataDir,
          HEADLESS_CLI_AUTH_TOKEN_FILENAME
        );
        for (const line of formatHeadlessCliAuthInstructions(result.profile, remoteAuthTokenPath)) {
          console.log(chalk.dim(line));
        }
      } catch (err) {
        console.error(chalk.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
        process.exit(1);
      }
    }
  );
