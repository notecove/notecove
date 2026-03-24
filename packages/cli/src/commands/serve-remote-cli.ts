/**
 * Remote CLI detection, installation, and version management for `notecove serve --ssh`.
 *
 * Provides helpers to:
 * - Locate the local CLI bundle for remote copying
 * - Detect notecove on a remote host via SSH (PATH + common locations)
 * - Check the remote Node.js version (must be 18+)
 * - Compare local vs remote CLI versions
 * - Install/upgrade the CLI on the remote via scp
 * - Orchestrate the full check-or-install flow with interactive prompt support
 */
import { spawn } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';
import readline from 'readline';
import chalk from 'chalk';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface RemoteCliInfo {
  /** Absolute path to the notecove binary on the remote */
  path: string;
  /** Whether it was found via PATH (i.e. `which notecove` succeeded) */
  inPath: boolean;
}

export type VersionComparison = 'older' | 'same' | 'newer';

export interface InstallRemoteCliOptions {
  sshHost: string;
  extraSSHOpts: string[];
  /** Directory containing cli.cjs and notecove wrapper (local dist-bundle/) */
  localBundleDir: string;
}

export interface CheckOrInstallOptions {
  sshHost: string;
  extraSSHOpts: string[];
  /** Whether --install-cli flag was set (auto-yes, no prompt) */
  installCli: boolean;
  /** Local CLI version string (from CLI_VERSION) */
  localVersion: string;
  /** Directory containing the local CLI bundle files */
  localBundleDir: string;
  /**
   * Skip the remote Node.js version check and attempt installation unconditionally.
   * Useful when node is installed but not detectable via bash -l (e.g. custom shell setups).
   * Has no effect without --install-cli.
   */
  force?: boolean;
}

// ─── Common locations to probe when notecove isn't on PATH ───────────────────

const COMMON_CLI_LOCATIONS = [
  '~/.local/bin/notecove',
  '~/bin/notecove',
  '/usr/local/bin/notecove',
  '~/.notecove/bin/notecove',
];

// ─── Bundle path resolution ───────────────────────────────────────────────────

/**
 * Locate the local dist-bundle/cli.cjs file from the running process.
 *
 * Works in two modes:
 * - Production (dist-bundle/notecove entry point): cli.cjs is in the same dir as the entry point
 * - Dev (dist/index.js entry point via tsx): dist-bundle is one level up from the entry dir
 *
 * Uses process.argv[1] (the entry point) to locate the bundle — avoids import.meta.url
 * which is unavailable in Jest's CJS test environment.
 *
 * @param searchDir Override for testing; defaults to the directory of process.argv[1]
 */
export function findLocalBundlePath(searchDir?: string): string {
  const dir = searchDir ?? path.dirname(process.argv[1] ?? '');
  const candidates = [
    path.resolve(dir, 'cli.cjs'),
    path.resolve(dir, '../dist-bundle', 'cli.cjs'),
    path.resolve(dir, '../../dist-bundle', 'cli.cjs'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error(
    `Cannot locate notecove CLI bundle for remote installation.\nSearched:\n${candidates.map((c) => `  - ${c}`).join('\n')}`
  );
}

// ─── Version comparison ───────────────────────────────────────────────────────

/**
 * Strip a leading 'v' and split into [major, minor, patch] integers.
 */
function parseSemver(v: string): [number, number, number] {
  const clean = v.replace(/^v/, '');
  const parts = clean.split('.').map(Number);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

/**
 * Compare local and remote CLI version strings.
 * "older" means remote is newer than local (local is behind).
 * "newer" means remote is older than local (local is ahead).
 */
export function compareVersions(local: string, remote: string): VersionComparison {
  const [lMaj, lMin, lPat] = parseSemver(local);
  const [rMaj, rMin, rPat] = parseSemver(remote);

  if (lMaj !== rMaj) return lMaj < rMaj ? 'older' : 'newer';
  if (lMin !== rMin) return lMin < rMin ? 'older' : 'newer';
  if (lPat !== rPat) return lPat < rPat ? 'older' : 'newer';
  return 'same';
}

// ─── SSH option translation ───────────────────────────────────────────────────

/**
 * Translate SSH argv tokens to scp-compatible argv tokens.
 *
 * Key difference: SSH uses `-p PORT` for port number; scp uses `-P PORT`.
 * All other flags pass through unchanged.
 */
export function translateSshOptsForScp(sshArgv: string[]): string[] {
  const result: string[] = [];
  for (let i = 0; i < sshArgv.length; i++) {
    if (sshArgv[i] === '-p' && i + 1 < sshArgv.length) {
      result.push('-P', sshArgv[i + 1]);
      i++; // consume the value token
    } else {
      result.push(sshArgv[i]);
    }
  }
  return result;
}

// ─── SSH helpers ──────────────────────────────────────────────────────────────

/** Run a command over SSH and return its stdout. Rejects on non-zero exit. */
function sshExec(sshHost: string, extraSSHOpts: string[], remoteCmd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ssh', [...extraSSHOpts, sshHost, remoteCmd], {
      stdio: 'pipe',
    });
    let out = '';
    proc.stdout.on('data', (d: Buffer) => (out += d.toString()));
    proc.on('close', (code) => {
      if (code !== 0) reject(new Error(`SSH command failed (exit ${code}): ${remoteCmd}`));
      else resolve(out);
    });
    proc.on('error', reject);
  });
}

/** Run an scp command to copy a local file to the remote. */
function scpCopy(localPath: string, remoteDest: string, scpOpts: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const args = [...scpOpts, localPath, remoteDest];
    const proc = spawn('scp', args, { stdio: 'pipe' });
    proc.stdout.on('data', () => {});
    proc.on('close', (code) => {
      if (code !== 0) reject(new Error(`scp failed (exit ${code}): ${localPath} → ${remoteDest}`));
      else resolve();
    });
    proc.on('error', reject);
  });
}

// ─── Remote CLI detection ─────────────────────────────────────────────────────

/**
 * Detect notecove on the remote host.
 *
 * First tries `which notecove`. If not in PATH, probes common install locations.
 * Returns the found path and whether it's on PATH, or null if not found anywhere.
 */
/**
 * Return the last non-empty line of output.
 * Guards against profile scripts (e.g. NVM) that echo messages to stdout
 * before the actual command output.
 */
function lastLine(output: string): string {
  return (
    output
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .at(-1) ?? ''
  );
}

export async function findRemoteCli(
  sshHost: string,
  extraSSHOpts: string[]
): Promise<RemoteCliInfo | null> {
  // Step 1: check PATH via a login shell so NVM/nodenv-managed paths are included.
  // bash -l sources /etc/profile and ~/.bash_profile, which is where these tools
  // add themselves to PATH. A bare non-interactive SSH session does not source them.
  const whichOutput = await sshExec(
    sshHost,
    extraSSHOpts,
    "bash -l -c 'which notecove 2>/dev/null || echo MISSING'"
  );
  const whichResult = lastLine(whichOutput);
  if (whichResult && whichResult !== 'MISSING') {
    return { path: whichResult, inPath: true };
  }

  // Step 2: probe common locations via login shell.
  // Use a for loop with unquoted tilde so bash expands ~ on the remote.
  // Double-quoted ~ is NOT expanded by bash.
  const locList = COMMON_CLI_LOCATIONS.join(' ');
  // The `; true` ensures the command exits 0 even when no location matches
  const probeCmd = `bash -l -c 'for p in ${locList}; do [ -x "$p" ] && echo "$p" && break; done; true'`;
  const probeOutput = await sshExec(sshHost, extraSSHOpts, probeCmd);
  const probePath = lastLine(probeOutput);
  if (probePath) {
    return { path: probePath, inPath: false };
  }

  return null;
}

// ─── Node.js version check ────────────────────────────────────────────────────

/**
 * Check that Node.js 18+ is installed on the remote.
 * Returns the version string (e.g. "v20.11.0") on success.
 * Throws a descriptive error if missing or too old.
 */
export async function checkRemoteNodeVersion(
  sshHost: string,
  extraSSHOpts: string[]
): Promise<string> {
  let output: string;
  try {
    output = await sshExec(
      sshHost,
      extraSSHOpts,
      "bash -l -c 'node --version 2>/dev/null || echo MISSING'"
    );
  } catch {
    throw new Error(
      'Node.js is not installed on the remote host. Install Node.js 18+ to use notecove.'
    );
  }

  const version = output.trim();
  if (!version || version === 'MISSING') {
    throw new Error(
      'Node.js is not installed on the remote host. Install Node.js 18+ to use notecove.'
    );
  }

  const [major] = parseSemver(version);
  if (major < 18) {
    throw new Error(`Remote Node.js ${version} is too old. notecove requires Node.js 18+.`);
  }

  return version;
}

// ─── Remote CLI installation ──────────────────────────────────────────────────

/** Remote install path constants */
const REMOTE_LIB_DIR = '~/.local/lib/notecove';
const REMOTE_BIN_DIR = '~/.local/bin';
const REMOTE_WRAPPER = `${REMOTE_LIB_DIR}/notecove`;
const REMOTE_BUNDLE = `${REMOTE_LIB_DIR}/cli.cjs`;

/**
 * Install or upgrade the notecove CLI on the remote host.
 *
 * Install layout:
 *   ~/.local/lib/notecove/cli.cjs   (main bundle)
 *   ~/.local/lib/notecove/notecove  (Node.js wrapper script)
 *   ~/.local/bin/notecove           (symlink → wrapper)
 */
export async function installRemoteCli(opts: InstallRemoteCliOptions): Promise<void> {
  const { sshHost, extraSSHOpts, localBundleDir } = opts;
  const scpOpts = translateSshOptsForScp(extraSSHOpts);

  // 1. Create remote lib directory
  // IMPORTANT: do NOT double-quote ~ in SSH remote commands — bash does not expand ~ inside "..."
  await sshExec(sshHost, extraSSHOpts, `mkdir -p ${REMOTE_LIB_DIR}`);

  // 2. Copy cli.cjs
  await scpCopy(path.join(localBundleDir, 'cli.cjs'), `${sshHost}:${REMOTE_BUNDLE}`, scpOpts);

  // 3. Copy notecove wrapper
  await scpCopy(path.join(localBundleDir, 'notecove'), `${sshHost}:${REMOTE_WRAPPER}`, scpOpts);

  // 4. Set executable bit + create ~/.local/bin symlink
  await sshExec(
    sshHost,
    extraSSHOpts,
    `chmod +x ${REMOTE_WRAPPER} && mkdir -p ${REMOTE_BIN_DIR} && ln -sf ${REMOTE_WRAPPER} ${REMOTE_BIN_DIR}/notecove`
  );

  // 5. Verify installation
  try {
    await sshExec(sshHost, extraSSHOpts, `${REMOTE_WRAPPER} --version`);
  } catch {
    throw new Error(`notecove install failed: could not run ${REMOTE_WRAPPER} --version on remote`);
  }
}

// ─── Orchestrator ─────────────────────────────────────────────────────────────

/**
 * Check whether notecove is installed on the remote and optionally install/upgrade it.
 *
 * Called before establishing the SSH tunnel in `notecove serve --ssh`.
 *
 * Behavior matrix:
 * | Found | Version  | --install-cli | Behavior                          |
 * |-------|----------|---------------|-----------------------------------|
 * | Yes   | Same     | any           | Log "up to date"                  |
 * | Yes   | Older    | false         | Warn "use --install-cli to upgrade"|
 * | Yes   | Older    | true          | Upgrade automatically             |
 * | Yes   | Newer    | any           | Warn "remote is newer"            |
 * | Yes   | not PATH | any           | Also warn "not on PATH"           |
 * | No    | —        | false + TTY   | Interactive prompt                |
 * | No    | —        | false + !TTY  | Warn + continue                   |
 * | No    | —        | true          | Install automatically             |
 */
export async function checkOrInstallRemoteCli(opts: CheckOrInstallOptions): Promise<void> {
  const { sshHost, extraSSHOpts, installCli, localVersion, localBundleDir, force } = opts;

  const remoteCliInfo = await findRemoteCli(sshHost, extraSSHOpts);

  if (remoteCliInfo) {
    // notecove exists on the remote — check version
    if (!remoteCliInfo.inPath) {
      console.warn(
        chalk.yellow(
          `⚠ notecove found at ${remoteCliInfo.path} but not on PATH. Add it to your PATH to run notecove commands on this host.`
        )
      );
    }

    // Get the remote version using its full path
    let remoteVersion: string;
    try {
      const output = await sshExec(sshHost, extraSSHOpts, `"${remoteCliInfo.path}" --version`);
      remoteVersion = output.trim();
    } catch {
      console.warn(
        chalk.yellow(`⚠ Could not determine remote notecove version. Continuing anyway.`)
      );
      return;
    }

    const comparison = compareVersions(localVersion, remoteVersion);

    if (comparison === 'same') {
      console.log(chalk.green(`✓ Remote notecove ${remoteVersion} is up to date.`));
    } else if (comparison === 'older') {
      // local is older than remote → remote is newer
      console.warn(
        chalk.yellow(`⚠ Remote notecove ${remoteVersion} is newer than local ${localVersion}.`)
      );
    } else {
      // local is newer than remote → remote is older
      if (installCli) {
        console.log(chalk.blue(`↑ Upgrading remote notecove ${remoteVersion} → ${localVersion}…`));
        await installRemoteCli({ sshHost, extraSSHOpts, localBundleDir });
        console.log(chalk.green(`✓ Remote notecove upgraded to ${localVersion}.`));
      } else {
        console.warn(
          chalk.yellow(
            `⚠ Remote notecove ${remoteVersion} is older than local ${localVersion}. Run with --install-cli to upgrade.`
          )
        );
      }
    }
    return;
  }

  // notecove not found on remote
  if (installCli) {
    await _installWithNodeCheck(sshHost, extraSSHOpts, localBundleDir, localVersion, force);
    return;
  }

  if (!process.stdin.isTTY) {
    console.warn(
      chalk.yellow(`⚠ notecove not found on remote. Run with --install-cli to auto-install.`)
    );
    return;
  }

  // Interactive prompt
  const answer = await askQuestion(chalk.cyan(`notecove not found on remote — install it? [y/N] `));
  if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
    await _installWithNodeCheck(sshHost, extraSSHOpts, localBundleDir, localVersion, force);
  } else {
    console.warn(
      chalk.yellow(
        `⚠ notecove not installed on remote. The tunnel will work but remote notecove commands won't be available until you install it.`
      )
    );
  }
}

async function _installWithNodeCheck(
  sshHost: string,
  extraSSHOpts: string[],
  localBundleDir: string,
  localVersion: string,
  force?: boolean
): Promise<void> {
  if (force) {
    console.warn(chalk.yellow(`⚠ Skipping Node.js check (--force). Attempting install anyway…`));
  } else {
    console.log(chalk.blue(`Checking Node.js on remote…`));
    await checkRemoteNodeVersion(sshHost, extraSSHOpts);
  }
  console.log(chalk.blue(`Installing notecove ${localVersion} on remote…`));
  await installRemoteCli({ sshHost, extraSSHOpts, localBundleDir });
  console.log(chalk.green(`✓ notecove ${localVersion} installed successfully.`));
}

function askQuestion(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}
