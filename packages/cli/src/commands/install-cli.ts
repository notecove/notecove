/**
 * `notecove install-cli --ssh user@host` — find-or-install notecove (and a usable
 * Node.js runtime) on a remote host, then cache the resolved paths so later commands
 * (e.g. `notecove link --ssh`, via `ensureRemoteCliReady`) can skip the login-shell
 * probe.
 *
 * Unlike `serve --install-cli`, this has no version-comparison UX — it only ensures
 * the remote is ready to run notecove and reports what it found/did.
 */
import { Command } from 'commander';
import chalk from 'chalk';
import { findRepoRoot } from './install-headless.js';
import { parseSSHOpts } from './serve.js';
import { installCliOnRemote } from '../lib/remote-cli-provision.js';

export const installCliCommand = new Command('install-cli')
  .description('Install (or locate) the notecove CLI and a usable Node.js runtime on a remote host')
  .requiredOption('--ssh <user@host>', 'Remote host to install notecove on')
  .option('--ssh-opts <opts>', 'Extra SSH options (e.g. "-i ~/.ssh/mykey -p 2222")')
  .option('--yes', 'Install a private Node.js runtime on the remote without prompting, if needed')
  .option('--force', 'Reinstall notecove on the remote even if already present')
  .action(async (options: { ssh: string; sshOpts?: string; yes?: boolean; force?: boolean }) => {
    try {
      const extraSSHOpts = parseSSHOpts(options.sshOpts);
      // No monorepo checkout above us (e.g. an installed end-user CLI) is not fatal —
      // installCliOnRemote falls back to downloading a published release. Only swallow
      // findRepoRoot's own "not found" error, not an unrelated failure.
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

      console.log(chalk.dim(`Checking notecove on ${options.ssh}…`));
      const result = await installCliOnRemote({
        sshHost: options.ssh,
        extraSSHOpts,
        repoRoot,
        autoAcceptBootstrap: options.yes,
        force: options.force,
      });

      console.log(chalk.green(`✓ notecove ready on ${options.ssh}`));
      console.log(chalk.dim(`  notecove: ${result.cliPath}`));
      console.log(chalk.dim(`  node:     ${result.nodePath}`));
    } catch (err) {
      console.error(chalk.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
      process.exit(1);
    }
  });
