import { Command } from 'commander';
import { spawn } from 'child_process';
import { listInstances, isInstanceAlive } from '@notecove/shared/constants/instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
import { getConfigOrFail } from '../utils/index.js';
import { checkOrInstallRemoteCli, findLocalBundlePath } from './serve-remote-cli.js';
import { CLI_VERSION } from '../version.js';
import chalk from 'chalk';

// ─── Types ─────────────────────────────────────────────────────────────────

export interface RemotePaths {
  socketPath: string;
  socketDir: string;
  registryDir: string;
  registryFile: string;
}

export interface SSHArgsOptions {
  sshHost: string;
  localSocket: string;
  remoteSocket: string;
  regDir: string;
  regFile: string;
  /** printf template for registry JSON — use %s where the PID goes */
  registryJsonTemplate: string;
  extraSSHOpts: string[];
}

// ─── Pure helpers (exported for testing) ───────────────────────────────────

/**
 * Given the remote platform string from `uname -s` and the instanceId,
 * return the platform-appropriate remote paths.
 */
export function getRemotePaths(platform: string, instanceId: string, homeDir = '~'): RemotePaths {
  if (platform === 'Darwin') {
    const base = `${homeDir}/Library/Application Support/Notecove`;
    return {
      socketPath: `${base}/sockets/${instanceId}.sock`,
      socketDir: `${base}/sockets`,
      registryDir: `${base}/instances`,
      registryFile: `${base}/instances/${instanceId}.json`,
    };
  }
  // Linux and everything else — XDG / .config
  const base = `${homeDir}/.config/notecove`;
  return {
    socketPath: `${base}/sockets/${instanceId}.sock`,
    socketDir: `${base}/sockets`,
    registryDir: `${base}/instances`,
    registryFile: `${base}/instances/${instanceId}.json`,
  };
}

/**
 * Build a printf-style template for the registry JSON.
 * The pid field uses %s so the remote shell can substitute $$ via printf.
 */
export function buildRegistryJson(instance: RunningInstanceInfo, remoteSocketPath: string): string {
  const record = {
    instanceId: instance.instanceId,
    profileId: instance.profileId,
    profileName: instance.profileName,
    pid: '%s',
    socketPath: remoteSocketPath,
    startedAt: instance.startedAt,
    version: instance.version,
  };
  // Produce JSON with %s as a literal placeholder (not a quoted string)
  // We replace the quoted "%s" with bare %s so printf substitutes it correctly
  return JSON.stringify(record).replace('"pid":"%s"', '"pid":%s');
}

/**
 * Build the SSH spawn args array for the tunnel + registry-write + keepalive command.
 * Using an array (not a shell string) avoids word-splitting issues with paths that
 * contain spaces (e.g., macOS "Application Support").
 */
export function buildSSHArgs(opts: SSHArgsOptions): string[] {
  const {
    sshHost,
    localSocket,
    remoteSocket,
    regDir,
    regFile,
    registryJsonTemplate,
    extraSSHOpts,
  } = opts;

  // Convert ~/... paths to $HOME/... so they expand inside double-quoted shell strings.
  // Single-quoted ~ does NOT expand — it creates a literal '~' directory on the remote.
  const sh = (p: string) => (p.startsWith('~/') ? `$HOME/${p.slice(2)}` : p);

  // Remote shell command:
  // 1. mkdir -p to ensure the registry dir exists (socket dir is pre-created before SSH spawns)
  // 2. printf the registry JSON with $$ substituted as the pid
  // 3. exec sleep infinity to keep the session (and -R forward) alive
  const remoteCmd = [
    `mkdir -p "${sh(regDir)}"`,
    `printf '${registryJsonTemplate}' "$$" > "${sh(regFile)}"`,
    `exec sleep infinity`,
  ].join('; ');

  return [...extraSSHOpts, '-R', `${remoteSocket}:${localSocket}`, sshHost, remoteCmd];
}

/**
 * Parse an --ssh-opts string into individual argv tokens.
 * Handles single-quoted strings (e.g., -o 'StrictHostKeyChecking no').
 */
export function parseSSHOpts(opts: string | undefined): string[] {
  if (!opts || !opts.trim()) return [];

  const tokens: string[] = [];
  let current = '';
  let inSingleQuote = false;

  for (let i = 0; i < opts.length; i++) {
    const ch = opts[i];
    if (ch === "'" && !inSingleQuote) {
      inSingleQuote = true;
    } else if (ch === "'" && inSingleQuote) {
      inSingleQuote = false;
    } else if (ch === ' ' && !inSingleQuote) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

// ─── Core logic ────────────────────────────────────────────────────────────

async function findLocalInstance(profileId: string): Promise<RunningInstanceInfo | null> {
  const instances = await listInstances();
  return instances.find((i) => i.profileId === profileId && isInstanceAlive(i)) ?? null;
}

interface RemoteInfo {
  platform: string;
  homeDir: string;
}

async function detectRemote(sshHost: string, extraSSHOpts: string[]): Promise<RemoteInfo> {
  return new Promise((resolve, reject) => {
    // Print home dir first, then platform — each on its own line
    const proc = spawn(
      'ssh',
      [...extraSSHOpts, sshHost, 'printf "%s\\n%s\\n" "$HOME" "$(uname -s)"'],
      { stdio: 'pipe' }
    );
    let out = '';
    proc.stdout.on('data', (d: Buffer) => (out += d.toString()));
    proc.on('close', (code) => {
      if (code !== 0) reject(new Error(`ssh detection failed with code ${code}`));
      else {
        const lines = out.trim().split('\n');
        resolve({ homeDir: lines[0] ?? '~', platform: lines[1] ?? 'Linux' });
      }
    });
    proc.on('error', reject);
  });
}

// ─── Print-only mode ───────────────────────────────────────────────────────

async function runPrintOnly(): Promise<void> {
  const { config } = getConfigOrFail();
  const instance = await findLocalInstance(config.profileId);

  if (!instance) {
    console.error(
      chalk.red(`No running Notecove instance found for profile "${config.profileId}"`)
    );
    console.error('Make sure Notecove is running.');
    process.exit(1);
  }

  const { instanceId, socketPath, profileId } = instance;
  const projects =
    config.scope.projects.mode === 'allowlist'
      ? config.scope.projects.allowedSlugs
      : ['<project-slug>'];

  // Show both platform variants since we don't know the remote
  const linuxPaths = getRemotePaths('Linux', instanceId);
  const macPaths = getRemotePaths('Darwin', instanceId);

  const linuxTemplate = buildRegistryJson(instance, linuxPaths.socketPath);

  const projectFlags = projects.map((p) => `--tasks-project ${p}`).join(' ');

  console.log(chalk.bold('\nNotecove local socket:'));
  console.log(`  ${socketPath}`);
  console.log(chalk.bold('\nTo project this profile to a remote machine:\n'));

  console.log(chalk.yellow('Step 1 — Forward the socket over SSH (run on this machine):'));
  console.log(chalk.dim('  # Linux remote:'));
  console.log(`  ssh -N -R '${linuxPaths.socketPath}:${socketPath}' user@remotehost &`);
  console.log(chalk.dim('  # macOS remote:'));
  console.log(`  ssh -N -R '${macPaths.socketPath}:${socketPath}' user@remotehost &`);

  console.log(chalk.yellow('\nStep 2 — Create instance registry on remote (Linux example):'));
  console.log(`  ssh user@remotehost 'mkdir -p ${linuxPaths.registryDir}'`);
  console.log(
    `  ssh user@remotehost "printf '${linuxTemplate}' \\"\\$\\$\\" > ${linuxPaths.registryFile}"`
  );

  console.log(chalk.yellow('\nStep 3 — Run notecove init on the remote:'));
  console.log(`  ssh user@remotehost 'notecove init --profile ${profileId} ${projectFlags}'`);
  console.log(chalk.dim('  (Approve the request in the local Notecove desktop app)'));
  console.log();
}

// ─── SSH-automated mode ────────────────────────────────────────────────────

async function runSSHMode(
  sshHost: string,
  options: { sshOpts?: string; installCli?: boolean; force?: boolean }
): Promise<void> {
  const { config } = getConfigOrFail();
  const instance = await findLocalInstance(config.profileId);

  if (!instance) {
    console.error(
      chalk.red(`No running Notecove instance found for profile "${config.profileId}"`)
    );
    console.error('Make sure Notecove is running.');
    process.exit(1);
  }

  const extraSSHOpts = parseSSHOpts(options.sshOpts);

  // Check (and optionally install) the notecove CLI on the remote before setting up the tunnel
  let localBundleDir: string;
  try {
    const bundlePath = findLocalBundlePath();
    localBundleDir = bundlePath.replace(/[\\/]cli\.cjs$/, '');
  } catch (err) {
    if (options.installCli) {
      console.warn(
        chalk.yellow(
          `⚠ Cannot locate local CLI bundle for remote installation: ${err instanceof Error ? err.message : String(err)}`
        )
      );
    }
    localBundleDir = '';
  }
  if (localBundleDir) {
    try {
      await checkOrInstallRemoteCli({
        sshHost,
        extraSSHOpts,
        installCli: options.installCli ?? false,
        localVersion: CLI_VERSION,
        localBundleDir,
        force: options.force,
      });
    } catch (err) {
      console.error(
        chalk.red(`CLI check failed: ${err instanceof Error ? err.message : String(err)}`)
      );
      process.exit(1);
    }
  }

  console.log(chalk.dim('Detecting remote platform...'));
  let remoteInfo: RemoteInfo;
  try {
    remoteInfo = await detectRemote(sshHost, extraSSHOpts);
  } catch {
    console.error(chalk.red(`Could not connect to ${sshHost} to detect platform.`));
    process.exit(1);
  }

  const { platform, homeDir } = remoteInfo;
  // Use the actual absolute home directory so that SSH's -R socket binding gets a real path.
  // sshd does NOT expand ~ in RemoteForward paths.
  const remote = getRemotePaths(platform, instance.instanceId, homeDir);

  // Pre-create the socket directory BEFORE spawning the tunnel.
  // SSH's -R forward binds the remote socket during the handshake — the directory
  // must already exist or the bind silently fails.
  const mkdirCmd = `mkdir -p "${remote.socketDir}" "${remote.registryDir}"`;
  try {
    await new Promise<void>((resolve, reject) => {
      const proc = spawn('ssh', [...extraSSHOpts, sshHost, mkdirCmd], { stdio: 'pipe' });
      proc.on('close', (code) =>
        code === 0 ? resolve() : reject(new Error(`mkdir on remote failed (exit ${code})`))
      );
      proc.on('error', reject);
    });
  } catch (err) {
    console.error(
      chalk.red(
        `Could not prepare remote directories: ${err instanceof Error ? err.message : String(err)}`
      )
    );
    process.exit(1);
  }

  const registryJsonTemplate = buildRegistryJson(instance, remote.socketPath);
  const sshArgs = buildSSHArgs({
    sshHost,
    localSocket: instance.socketPath,
    remoteSocket: remote.socketPath,
    regDir: remote.registryDir,
    regFile: remote.registryFile,
    registryJsonTemplate,
    extraSSHOpts,
  });

  const projects =
    config.scope.projects.mode === 'allowlist'
      ? config.scope.projects.allowedSlugs
      : ['<project-slug>'];
  const projectFlags = projects.map((p) => `--tasks-project ${p}`).join(' ');

  console.log(chalk.green(`\nConnecting to ${sshHost} (${platform})...`));

  const sshProc = spawn('ssh', sshArgs, { stdio: ['ignore', 'ignore', 'inherit'] });

  // Give SSH a moment to establish the connection and write the registry
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      resolve();
    }, 2000);

    sshProc.on('error', (err) => {
      if (!settled) {
        clearTimeout(timer);
        settled = true;
        reject(err);
      }
    });

    sshProc.on('close', (code) => {
      if (!settled) {
        clearTimeout(timer);
        settled = true;
        if (code !== null && code !== 0) {
          reject(new Error(`SSH exited with code ${code}`));
        } else {
          resolve();
        }
      }
    });
  });

  console.log(chalk.green('✓ Tunnel active'));
  console.log(chalk.bold(`\nProfile "${instance.profileName}" is now available on ${sshHost}.`));
  console.log(chalk.yellow('\nNext — run this on the remote to finish setup:'));
  console.log(`  notecove init --profile ${instance.profileId} ${projectFlags}`);
  console.log(chalk.dim('  (Approve the request in the local Notecove desktop app)'));
  console.log(chalk.dim('\nPress Ctrl+C to stop the tunnel.\n'));

  // Stay alive until interrupted
  await new Promise<void>((resolve) => {
    const cleanup = async () => {
      console.log(chalk.dim('\nShutting down tunnel...'));
      sshProc.kill('SIGTERM');

      // Best-effort: remove registry file on remote
      try {
        const rmProc = spawn('ssh', [...extraSSHOpts, sshHost, `rm -f '${remote.registryFile}'`], {
          stdio: 'ignore',
        });
        await new Promise<void>((res) => rmProc.on('close', () => res()));
      } catch {
        // ignore cleanup errors
      }

      resolve();
    };

    process.once('SIGINT', () => void cleanup());
    process.once('SIGTERM', () => void cleanup());

    sshProc.on('close', () => {
      console.log(chalk.yellow('\nSSH connection closed.'));
      resolve();
    });
  });
}

// ─── Command definition ────────────────────────────────────────────────────

export const serveCommand = new Command('serve')
  .description(
    'Project a local Notecove profile to a remote machine via SSH Unix socket forwarding'
  )
  .option('--ssh <user@host>', 'Remote host to connect to (automated SSH mode)')
  .option('--ssh-opts <opts>', 'Extra SSH options (e.g. "-i ~/.ssh/mykey -p 2222")')
  .option('--install-cli', 'Auto-install/upgrade the notecove CLI on the remote (no prompt)')
  .option(
    '--force',
    'Skip the remote Node.js version check and attempt install unconditionally (use with --install-cli)'
  )
  .action(
    async (options: { ssh?: string; sshOpts?: string; installCli?: boolean; force?: boolean }) => {
      try {
        if (options.installCli && !options.ssh) {
          console.warn(chalk.yellow('note: --install-cli has no effect without --ssh'));
        }
        if (options.force && !options.installCli) {
          console.warn(chalk.yellow('note: --force has no effect without --install-cli'));
        }
        if (options.ssh) {
          await runSSHMode(options.ssh, {
            sshOpts: options.sshOpts,
            installCli: options.installCli,
            force: options.force,
          });
        } else {
          await runPrintOnly();
        }
      } catch (err) {
        console.error(chalk.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
        process.exit(1);
      }
    }
  );
