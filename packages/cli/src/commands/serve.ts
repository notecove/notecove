import { Command } from 'commander';
import { spawn, spawnSync } from 'child_process';
import { mkdtempSync, rmSync, readFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { listInstances, isInstanceAlive } from '@notecove/shared/constants/instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';
import { getConfigOrFail } from '../utils/index.js';
import type { NotecoveConfig } from '../config/types.js';
import { findLocalBundlePath } from './serve-remote-cli.js';
import { CLI_VERSION } from '../version.js';
import chalk from 'chalk';

// ─── Types ─────────────────────────────────────────────────────────────────

interface RemotePaths {
  socketPath: string;
  socketDir: string;
  registryDir: string;
  registryFile: string;
}

interface SSHArgsOptions {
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
    `exec tail -f /dev/null`,
  ].join('; ');

  return [
    ...extraSSHOpts,
    '-o',
    'ServerAliveInterval=30',
    '-o',
    'ServerAliveCountMax=3',
    '-R',
    `${remoteSocket}:${localSocket}`,
    sshHost,
    remoteCmd,
  ];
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

/**
 * Returns true if `autossh` is available on PATH.
 * Synchronous — `which` is a fast probe and doesn't warrant async machinery.
 */
export function checkAutosshAvailable(): boolean {
  const result = spawnSync('which', ['autossh'], { stdio: 'ignore' });
  return result.status === 0;
}

// ─── Auth-copy helpers (exported for testing) ─────────────────────────────

/**
 * Return the remote path for the .notecove config file.
 * Always uses XDG location (~/.config/notecove/.notecove) on both platforms.
 */
export function getRemoteConfigPath(homeDir = '~'): string {
  return `${homeDir}/.config/notecove/.notecove`;
}

/** Options for narrowing the scope when copying config to remote. */
interface ScopeOverrides {
  /** Restrict projects to these slugs (must be subset of original allowlist, or any slugs if mode is 'all'). */
  tasksProject?: string[];
  /** Strip notes/storage access entirely. */
  noNotes?: boolean;
  /** Strip SD admin permission. */
  noSdAdmin?: boolean;
}

/**
 * Build the .notecove JSON for the remote machine.
 * Copies version, profileId, scope, sharedSecret. Excludes mcpSecret, instanceId, and computed fields.
 * Optionally applies scope narrowing via overrides.
 */
export function buildRemoteConfigJson(config: NotecoveConfig, overrides?: ScopeOverrides): string {
  let scope = { ...config.scope };

  if (overrides?.tasksProject) {
    if (scope.projects.mode === 'allowlist') {
      const invalid = overrides.tasksProject.filter(
        (s) => !scope.projects.allowedSlugs.includes(s)
      );
      if (invalid.length > 0) {
        throw new Error(
          `Project slug(s) ${invalid.join(', ')} not in the local scope (${scope.projects.allowedSlugs.join(', ')})`
        );
      }
    }
    scope = {
      ...scope,
      projects: { mode: 'allowlist', allowedSlugs: overrides.tasksProject },
    };
  }

  if (overrides?.noNotes) {
    scope = { ...scope, storage: { mode: 'none' } };
  }

  if (overrides?.noSdAdmin) {
    const { sdAdmin: _, ...rest } = scope;
    scope = rest;
  }

  return JSON.stringify(
    {
      version: config.version,
      profileId: config.profileId,
      scope,
      sharedSecret: config.sharedSecret,
    },
    null,
    2
  );
}

/**
 * Build a shell command that writes the config JSON to the remote path.
 * Uses base64 encoding for safe payload transfer over SSH.
 * Backs up existing .notecove to .notecove.bak before overwriting.
 */
export function buildConfigWriteCommand(configJson: string, remotePath: string): string {
  const b64 = Buffer.from(configJson).toString('base64');
  // Convert ~/... to $HOME/... for shell expansion inside double-quoted strings
  const sh = (p: string) => (p.startsWith('~/') ? `$HOME/${p.slice(2)}` : p);
  const rp = sh(remotePath);
  const dir = rp.substring(0, rp.lastIndexOf('/'));

  return [
    `mkdir -p "${dir}"`,
    `[ -f "${rp}" ] && cp "${rp}" "${rp}.bak"`,
    `echo '${b64}' | base64 -d > "${rp}"`,
    `chmod 600 "${rp}"`,
  ].join('; ');
}

/**
 * Build a shell command that removes the remote .notecove config and restores .notecove.bak if present.
 * Used during tunnel cleanup (Ctrl+C).
 */
export function buildConfigCleanupCommand(remotePath: string): string {
  const sh = (p: string) => (p.startsWith('~/') ? `$HOME/${p.slice(2)}` : p);
  const rp = sh(remotePath);
  return [`rm -f "${rp}"`, `[ -f "${rp}.bak" ] && mv "${rp}.bak" "${rp}"`].join('; ');
}

// ─── Remote setup script (exported for testing) ───────────────────────────

interface SetupScriptOptions {
  instanceId: string;
  /** If true, unconditionally install the CLI (check node version unless force=true). */
  installCli?: boolean;
  /** base64-encoded cli.cjs content (required when installCli=true). */
  cliB64?: string;
  /** base64-encoded notecove wrapper content (required when installCli=true). */
  wrapperB64?: string;
  /** Local CLI version string — used in install log messages. */
  localVersion?: string;
  /** Skip node version check (--force). */
  force?: boolean;
  /** .notecove JSON to write on the remote (omit mcpSecret/instanceId before passing). */
  authConfigJson?: string;
}

interface SetupResult {
  platform: string;
  homeDir: string;
}

/**
 * Build a bash script that, when piped to `ssh host bash -s`, performs all pre-tunnel setup:
 * platform detection, socket/registry dir creation, optional CLI install, optional .notecove write.
 * Outputs NC_PLATFORM and NC_HOME to stdout; user-visible messages go to stderr.
 */
export function buildSetupScript(opts: SetupScriptOptions): string {
  const parts: string[] = [
    '#!/usr/bin/env bash',
    'set -e',
    '',
    '# ─── Platform + dirs ─────────────────────────────────────────────────────────',
    'NC_PLATFORM="$(uname -s)"',
    'NC_HOME="$HOME"',
    '',
    'if [ "$NC_PLATFORM" = "Darwin" ]; then',
    '  NC_SOCKET_DIR="$NC_HOME/Library/Application Support/Notecove/sockets"',
    '  NC_INSTANCES_DIR="$NC_HOME/Library/Application Support/Notecove/instances"',
    'else',
    '  NC_SOCKET_DIR="$NC_HOME/.config/notecove/sockets"',
    '  NC_INSTANCES_DIR="$NC_HOME/.config/notecove/instances"',
    'fi',
    'mkdir -p "$NC_SOCKET_DIR" "$NC_INSTANCES_DIR"',
    // Remove any stale socket from a previous session — SSH -R bind fails if the file exists.
    `rm -f "$NC_SOCKET_DIR/${opts.instanceId}.sock"`,
    '',
  ];

  if (opts.installCli) {
    if (!opts.force) {
      parts.push(
        '# ─── Node.js version check ───────────────────────────────────────────────────',
        'NC_NODE="$(bash -l -c \'node --version 2>/dev/null\' 2>/dev/null || echo MISSING)"',
        'if [ "$NC_NODE" = "MISSING" ]; then',
        '  echo "ERROR: Node.js is not installed on the remote. Install Node.js 18+ to use notecove." >&2',
        '  exit 1',
        'fi',
        'NC_NODE_MAJOR="$(printf \'%s\' "$NC_NODE" | sed \'s/v//\' | cut -d. -f1)"',
        'if [ "$NC_NODE_MAJOR" -lt 18 ] 2>/dev/null; then',
        `  echo "ERROR: Remote Node.js $NC_NODE is too old. notecove requires Node.js 18+." >&2`,
        '  exit 1',
        'fi',
        ''
      );
    }

    parts.push(
      '# ─── CLI install ─────────────────────────────────────────────────────────────',
      'NC_LIB="$NC_HOME/.local/lib/notecove"',
      'NC_BIN="$NC_HOME/.local/bin"',
      'mkdir -p "$NC_LIB" "$NC_BIN"',
      '',
      "{ base64 -d << 'NC_CLI_B64'",
      opts.cliB64 ?? '',
      'NC_CLI_B64',
      '} > "$NC_LIB/cli.cjs"',
      '',
      "{ base64 -d << 'NC_WRAPPER_B64'",
      opts.wrapperB64 ?? '',
      'NC_WRAPPER_B64',
      '} > "$NC_LIB/notecove"',
      '',
      'chmod +x "$NC_LIB/notecove"',
      'ln -sf "$NC_LIB/notecove" "$NC_BIN/notecove"',
      `printf '✓ notecove ${opts.localVersion ?? ''} installed\\n' >&2`,
      ''
    );
  } else {
    // No install — probe for existing CLI and warn if outdated or missing
    const commonLocations = [
      '~/.local/bin/notecove',
      '~/bin/notecove',
      '/usr/local/bin/notecove',
      '~/.notecove/bin/notecove',
    ].join(' ');

    parts.push(
      '# ─── CLI version check ───────────────────────────────────────────────────────',
      `NC_CLI_PATH="$(bash -l -c 'which notecove 2>/dev/null || for p in ${commonLocations}; do [ -x "$p" ] && echo "$p" && break; done' 2>/dev/null || true)"`,
      'if [ -z "$NC_CLI_PATH" ]; then',
      '  echo "⚠ notecove not found on remote. Run with --install-cli to auto-install." >&2',
      'else',
      '  if ! "$NC_CLI_PATH" --version > /dev/null 2>&1; then',
      '    echo "⚠ Could not determine remote notecove version." >&2',
      '  fi',
      'fi',
      ''
    );
  }

  if (opts.authConfigJson) {
    const b64 = Buffer.from(opts.authConfigJson).toString('base64');
    parts.push(
      '# ─── .notecove write ─────────────────────────────────────────────────────────',
      'NC_CONFIG="$NC_HOME/.config/notecove/.notecove"',
      'mkdir -p "$NC_HOME/.config/notecove"',
      'if [ -f "$NC_CONFIG" ]; then',
      '  cp "$NC_CONFIG" "$NC_CONFIG.bak"',
      "  printf '⚠ Existing .notecove backed up to .notecove.bak\\n' >&2",
      'fi',
      `{ base64 -d << 'NC_AUTH_B64'`,
      b64,
      'NC_AUTH_B64',
      '} > "$NC_CONFIG"',
      'chmod 600 "$NC_CONFIG"',
      "printf '✓ Auth config copied\\n' >&2",
      ''
    );
  }

  parts.push(
    '# ─── Structured output ───────────────────────────────────────────────────────',
    'printf \'NC_PLATFORM=%s\\n\' "$NC_PLATFORM"',
    'printf \'NC_HOME=%s\\n\' "$NC_HOME"'
  );

  return parts.join('\n') + '\n';
}

/**
 * Parse NC_* key=value lines from the setup script stdout.
 */
export function parseSetupOutput(output: string): SetupResult {
  const vars: Record<string, string> = {};
  for (const line of output.split('\n')) {
    const m = line.match(/^(NC_\w+)=(.*)$/);
    if (m) vars[m[1]] = m[2] ?? '';
  }
  return {
    platform: vars['NC_PLATFORM'] ?? 'Linux',
    homeDir: vars['NC_HOME'] ?? '~',
  };
}

/**
 * Return SSH option tokens that establish a ControlMaster multiplexing socket.
 * Pass these to every SSH/SCP call in a session to reuse a single TCP connection.
 * Clean up with: ssh -S <socketPath> -O exit <host>
 */
export function buildControlMasterOpts(socketPath: string): string[] {
  return [
    '-o',
    'ControlMaster=auto',
    '-o',
    `ControlPath=${socketPath}`,
    '-o',
    'ControlPersist=300',
  ];
}

/** Auth forwarding options for serve command. */
interface AuthOptions {
  withAuth: true;
  scopeOverrides: ScopeOverrides;
}

// ─── Core logic ────────────────────────────────────────────────────────────

async function findLocalInstance(profileId: string): Promise<RunningInstanceInfo | null> {
  const instances = await listInstances();
  return instances.find((i) => i.profileId === profileId && isInstanceAlive(i)) ?? null;
}

/**
 * Pipe a setup bash script to `ssh host bash -s` in a single connection.
 * Stdout is captured and parsed for NC_* structured output lines.
 * Stderr is inherited so progress messages reach the user.
 */
async function runRemoteSetup(
  sshHost: string,
  extraSSHOpts: string[],
  script: string
): Promise<SetupResult> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ssh', [...extraSSHOpts, sshHost, 'bash -s'], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let stdout = '';
    proc.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Remote setup failed with exit code ${code}`));
      } else {
        resolve(parseSetupOutput(stdout));
      }
    });
    proc.on('error', reject);
    proc.stdin.write(script);
    proc.stdin.end();
  });
}

// ─── Print-only mode ───────────────────────────────────────────────────────

async function runPrintOnly(auth?: AuthOptions): Promise<void> {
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

  if (auth) {
    const remoteConfigJson = buildRemoteConfigJson(config, auth.scopeOverrides);
    const remoteConfigPath = getRemoteConfigPath();
    const b64 = Buffer.from(remoteConfigJson).toString('base64');

    console.log(chalk.yellow('\nStep 3 — Copy auth config to remote:'));
    console.log(chalk.dim('  # Back up any existing config:'));
    console.log(
      `  ssh user@remotehost '[ -f ${remoteConfigPath} ] && cp ${remoteConfigPath} ${remoteConfigPath}.bak'`
    );
    console.log(chalk.dim('  # Write the config:'));
    console.log(
      `  ssh user@remotehost 'mkdir -p ~/.config/notecove && echo "${b64}" | base64 -d > ${remoteConfigPath} && chmod 600 ${remoteConfigPath}'`
    );
    console.log(
      chalk.dim('  (No init or approval needed — auth is shared from your local config)')
    );
  } else {
    console.log(chalk.yellow('\nStep 3 — Run notecove init on the remote:'));
    console.log(`  ssh user@remotehost 'notecove init --profile ${profileId} ${projectFlags}'`);
    console.log(chalk.dim('  (Approve the request in the local Notecove desktop app)'));
  }

  console.log();
}

// ─── SSH-automated mode ────────────────────────────────────────────────────

async function runSSHMode(
  sshHost: string,
  options: {
    sshOpts?: string;
    installCli?: boolean;
    force?: boolean;
    auth?: AuthOptions;
    reconnectAttempts?: number;
  }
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

  const userSSHOpts = parseSSHOpts(options.sshOpts);

  // Set up SSH ControlMaster so the setup SSH and tunnel SSH share one TCP connection.
  const cmDir = mkdtempSync(path.join(os.tmpdir(), 'notecove-cm-'));
  const cmSocket = path.join(cmDir, 'cm.sock');
  const extraSSHOpts = [...buildControlMasterOpts(cmSocket), ...userSSHOpts];

  // Read local CLI bundle files for inline install (if requested)
  let cliB64: string | undefined;
  let wrapperB64: string | undefined;
  if (options.installCli) {
    try {
      const cliPath = findLocalBundlePath();
      cliB64 = readFileSync(cliPath).toString('base64');
      wrapperB64 = readFileSync(path.join(path.dirname(cliPath), 'notecove')).toString('base64');
    } catch (err) {
      console.warn(
        chalk.yellow(
          `⚠ Cannot locate local CLI bundle for remote installation: ${err instanceof Error ? err.message : String(err)}`
        )
      );
    }
  }

  // Build and run the single setup script (platform detect + dirs + optional install + optional auth)
  const setupScript = buildSetupScript({
    instanceId: instance.instanceId,
    installCli: options.installCli,
    cliB64,
    wrapperB64,
    localVersion: CLI_VERSION,
    force: options.force,
    authConfigJson: options.auth
      ? buildRemoteConfigJson(config, options.auth.scopeOverrides)
      : undefined,
  });

  console.log(chalk.dim('Setting up remote...'));
  let setupResult: SetupResult;
  try {
    setupResult = await runRemoteSetup(sshHost, extraSSHOpts, setupScript);
  } catch (err) {
    console.error(
      chalk.red(`Remote setup failed: ${err instanceof Error ? err.message : String(err)}`)
    );
    process.exit(1);
  }

  const { platform, homeDir } = setupResult;
  // Use the actual absolute home directory so that SSH's -R socket binding gets a real path.
  // sshd does NOT expand ~ in RemoteForward paths.
  const remote = getRemotePaths(platform, instance.instanceId, homeDir);
  const remoteConfigPath = options.auth ? getRemoteConfigPath(homeDir) : undefined;

  const registryJsonTemplate = buildRegistryJson(instance, remote.socketPath);

  // autossh manages its own reconnection — strip ControlMaster opts so a stale
  // local socket doesn't interfere with autossh's reconnect attempts.
  const hasAutossh = checkAutosshAvailable();
  const tunnelExtraOpts = hasAutossh ? userSSHOpts : extraSSHOpts;

  const sshArgs = buildSSHArgs({
    sshHost,
    localSocket: instance.socketPath,
    remoteSocket: remote.socketPath,
    regDir: remote.registryDir,
    regFile: remote.registryFile,
    registryJsonTemplate,
    extraSSHOpts: tunnelExtraOpts,
  });

  const spawnTunnel = (): ReturnType<typeof spawn> => {
    if (hasAutossh) {
      return spawn('autossh', ['-M', '0', ...sshArgs], {
        stdio: ['ignore', 'ignore', 'inherit'],
        env: { ...process.env, AUTOSSH_GATETIME: '0' },
      });
    }
    return spawn('ssh', sshArgs, { stdio: ['ignore', 'ignore', 'inherit'] });
  };

  console.log(chalk.green(`\nConnecting to ${sshHost} (${platform})...`));
  if (hasAutossh) console.log(chalk.dim('(using autossh for automatic reconnection)'));

  let currentProc = spawnTunnel();

  // Give the tunnel a moment to establish the connection and write the registry.
  // Exit immediately if it dies before the window elapses.
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      resolve();
    }, 2000);

    currentProc.on('error', (err) => {
      if (!settled) {
        clearTimeout(timer);
        settled = true;
        reject(err);
      }
    });

    currentProc.on('close', (code) => {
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

  if (options.auth) {
    console.log(chalk.green('✓ Auth is already configured on the remote — no init needed.'));
  } else {
    const projects =
      config.scope.projects.mode === 'allowlist'
        ? config.scope.projects.allowedSlugs
        : ['<project-slug>'];
    const projectFlags = projects.map((p) => `--tasks-project ${p}`).join(' ');
    console.log(chalk.yellow('\nNext — run this on the remote to finish setup:'));
    console.log(`  notecove init --profile ${instance.profileId} ${projectFlags}`);
    console.log(chalk.dim('  (Approve the request in the local Notecove desktop app)'));
  }

  console.log(chalk.dim('\nPress Ctrl+C to stop the tunnel.\n'));

  // ── Keep alive ─────────────────────────────────────────────────────────────

  let stopping = false;
  let abortReconnectDelay: (() => void) | null = null;

  const sigintHandler = () => {
    stopping = true;
    currentProc.kill('SIGTERM');
    abortReconnectDelay?.();
  };
  process.once('SIGINT', sigintHandler);
  process.once('SIGTERM', sigintHandler);

  const doRemoteCleanup = async () => {
    console.log(chalk.dim('\nShutting down tunnel...'));

    // Best-effort: remove registry file on remote
    try {
      const rmProc = spawn('ssh', [...extraSSHOpts, sshHost, `rm -f '${remote.registryFile}'`], {
        stdio: 'ignore',
      });
      await new Promise<void>((res) => rmProc.on('close', () => res()));
    } catch {
      // ignore
    }

    // Best-effort: restore auth config backup on remote
    if (remoteConfigPath) {
      try {
        const cleanupCmd = buildConfigCleanupCommand(remoteConfigPath);
        const cleanProc = spawn('ssh', [...extraSSHOpts, sshHost, cleanupCmd], {
          stdio: 'ignore',
        });
        await new Promise<void>((res) => cleanProc.on('close', () => res()));
      } catch {
        // ignore
      }
    }

    // Close ControlMaster and remove its temp directory
    try {
      const exitProc = spawn('ssh', [...userSSHOpts, '-S', cmSocket, '-O', 'exit', sshHost], {
        stdio: 'ignore',
      });
      await new Promise<void>((res) => exitProc.on('close', () => res()));
    } catch {
      // ignore
    }
    try {
      rmSync(cmDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };

  if (hasAutossh) {
    // autossh handles reconnection internally — wait for exit or Ctrl+C
    await new Promise<void>((resolve) => {
      currentProc.on('close', () => {
        if (!stopping) console.log(chalk.yellow('\nautossh exited.'));
        resolve();
      });
    });
  } else {
    // JS reconnect loop
    const maxAttempts = options.reconnectAttempts ?? 0;
    let reconnectCount = 0;

    while (!stopping) {
      await new Promise<void>((resolve) => {
        currentProc.on('close', resolve);
      });

      if (stopping) break;

      reconnectCount++;
      if (maxAttempts > 0 && reconnectCount > maxAttempts) {
        console.log(
          chalk.red(
            `\n[notecove serve] Max reconnect attempts (${maxAttempts}) reached. Giving up.`
          )
        );
        break;
      }

      console.log(chalk.yellow('[notecove serve] tunnel dropped — reconnecting...'));

      // 2s delay before respawning; Ctrl+C aborts it immediately
      await new Promise<void>((res) => {
        const timer = setTimeout(res, 2000);
        abortReconnectDelay = () => {
          clearTimeout(timer);
          res();
        };
      });
      abortReconnectDelay = null;

      if (stopping) break;

      currentProc = spawnTunnel();
    }
  }

  // Remove SIGINT/SIGTERM listeners if they haven't fired (e.g. autossh exited naturally)
  process.removeListener('SIGINT', sigintHandler);
  process.removeListener('SIGTERM', sigintHandler);

  await doRemoteCleanup();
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
  .option(
    '--with-auth',
    'Copy local .notecove config to the remote so it shares the same auth (skips notecove init on remote)'
  )
  .option(
    '--tasks-project <slug...>',
    'Restrict the remote config to these project slug(s) only (requires --with-auth)'
  )
  .option('--no-notes', 'Strip notes/storage access from the remote config (requires --with-auth)')
  .option(
    '--no-sd-admin',
    'Strip SD admin permission from the remote config (requires --with-auth)'
  )
  .option(
    '--reconnect-attempts <n>',
    'Max SSH reconnect attempts before giving up (0 = infinite)',
    (v: string) => parseInt(v, 10),
    0
  )
  .action(
    async (options: {
      ssh?: string;
      sshOpts?: string;
      installCli?: boolean;
      force?: boolean;
      withAuth?: boolean;
      tasksProject?: string[];
      notes?: boolean; // commander inverts --no-notes to options.notes = false
      sdAdmin?: boolean; // commander inverts --no-sd-admin to options.sdAdmin = false
      reconnectAttempts?: number;
    }) => {
      try {
        if (options.installCli && !options.ssh) {
          console.warn(chalk.yellow('note: --install-cli has no effect without --ssh'));
        }
        if (options.force && !options.installCli) {
          console.warn(chalk.yellow('note: --force has no effect without --install-cli'));
        }
        if (options.tasksProject && !options.withAuth) {
          console.warn(chalk.yellow('note: --tasks-project has no effect without --with-auth'));
        }
        if (options.notes === false && !options.withAuth) {
          console.warn(chalk.yellow('note: --no-notes has no effect without --with-auth'));
        }
        if (options.sdAdmin === false && !options.withAuth) {
          console.warn(chalk.yellow('note: --no-sd-admin has no effect without --with-auth'));
        }

        const authOptions = options.withAuth
          ? {
              withAuth: true as const,
              scopeOverrides: {
                tasksProject: options.tasksProject,
                noNotes: options.notes === false,
                noSdAdmin: options.sdAdmin === false,
              } as ScopeOverrides,
            }
          : undefined;

        if (options.ssh) {
          await runSSHMode(options.ssh, {
            sshOpts: options.sshOpts,
            installCli: options.installCli,
            force: options.force,
            auth: authOptions,
            reconnectAttempts: options.reconnectAttempts ?? 0,
          });
        } else {
          await runPrintOnly(authOptions);
        }
      } catch (err) {
        console.error(chalk.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
        process.exit(1);
      }
    }
  );
