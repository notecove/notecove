/**
 * `notecove install-headless --ssh user@host` — install the headless NoteCove daemon
 * (a self-contained Node SEA bundle, no system Node/Electron needed on the remote) as a
 * user-level service (systemd on Linux, launchd on macOS) on a remote host.
 *
 * Resolves/builds the release locally, ships it, and manages the remote service
 * lifecycle via `installHeadlessOnRemote`. Also runs `install-cli`'s provisioning as a
 * convenience step so `notecove link --ssh host` works afterward without a separate
 * manual step.
 */
import { Command } from 'commander';
import { existsSync } from 'fs';
import path from 'path';
import chalk from 'chalk';
import { parseSSHOpts } from './serve.js';
import { findLocalBundlePath } from './serve-remote-cli.js';
import { installHeadlessOnRemote } from '../headless-install/orchestrate.js';

/**
 * Locates the monorepo root (the directory containing `pnpm-workspace.yaml`) by walking
 * up from the running process's entry point.
 *
 * @param searchDir Override for testing; defaults to the directory of `process.argv[1]`.
 */
export function findRepoRoot(searchDir?: string): string {
  let dir = searchDir ?? path.dirname(process.argv[1] ?? '');
  for (let i = 0; i < 10; i++) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(
    `Cannot locate repo root (pnpm-workspace.yaml) above ${searchDir ?? process.argv[1]}`
  );
}

export const installHeadlessCommand = new Command('install-headless')
  .description('Install the headless NoteCove daemon as a user-level service on a remote host')
  .requiredOption('--ssh <user@host>', 'Remote host to install the headless daemon on')
  .option('--ssh-opts <opts>', 'Extra SSH options (e.g. "-i ~/.ssh/mykey -p 2222")')
  .option('--profile <name>', 'Profile name for the daemon to use', 'default')
  .option('--yes', 'Install a private Node.js runtime on the remote without prompting, if needed')
  .option(
    '--binary <dir-or-tarball>',
    'Ship this pre-built release dir or .tar.gz as-is, skipping build-on-demand resolution'
  )
  .action(
    async (options: {
      ssh: string;
      sshOpts?: string;
      profile: string;
      yes?: boolean;
      binary?: string;
    }) => {
      try {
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
        const localBundleDir = path.dirname(findLocalBundlePath());

        console.log(chalk.dim(`Installing headless daemon on ${options.ssh}…`));
        const result = await installHeadlessOnRemote({
          sshHost: options.ssh,
          extraSSHOpts,
          repoRoot,
          localBundleDir,
          profile: options.profile,
          autoAcceptBootstrap: options.yes,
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
      } catch (err) {
        console.error(chalk.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
        process.exit(1);
      }
    }
  );
