/**
 * Remote CLI/Node.js provisioning for notecove over SSH.
 *
 * Extracted from `commands/serve-remote-cli.ts` (which re-exports the pieces it still
 * uses, unchanged, so `serve --install-cli`'s behavior and tests are untouched) and
 * extended for Phase J (`notecove install-cli`):
 *
 * - `findRemoteCli` / `checkRemoteNodeVersion` / `installRemoteCli`: detect and install
 *   notecove on a remote host via SSH (PATH + common locations; scp-based install).
 * - `findRemoteNodePath` / `bootstrapRemoteNode` / `ensureRemoteNodeAvailable`: resolve a
 *   usable Node.js on the remote, offering to install a private (no-sudo) runtime when
 *   none is found.
 * - `readRemoteInstallCache` / `writeRemoteInstallCache`: cache the resolved absolute
 *   paths (`~/.notecove/remote-install.json` on the remote) so repeat connections skip
 *   the login-shell probe.
 * - `ensureRemoteCliReady`: the fail-fast check `notecove link --ssh` calls before
 *   spawning `sync-agent` on the remote — tries the cache first, falls back to a fresh
 *   probe (refreshing the cache) if it's stale, and throws an explicit
 *   "run notecove install-cli first" error if nothing is found at all. It never
 *   installs anything itself.
 * - `installCliOnRemote`: the orchestrator behind the standalone `notecove install-cli`
 *   command — find-or-install Node, find-or-install the CLI, then write the cache.
 */
import { spawn } from 'child_process';
import readline from 'readline';
import type { RemotePlatform } from '../headless-install/detect-remote-platform.js';
import { platformArchKey } from '../headless-install/platform-arch.js';
import { resolveTarballPath } from '../headless-install/resolve-release-tarball.js';
import { CLI_VERSION } from '../version.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface RemoteCliInfo {
  /** Absolute path to the notecove binary on the remote */
  path: string;
  /** Whether it was found via PATH (i.e. `which notecove` succeeded) */
  inPath: boolean;
}

export interface InstallRemoteCliOptions {
  sshHost: string;
  extraSSHOpts: string[];
  /** Monorepo root, if running from a checkout; null for an installed CLI with none. */
  repoRoot: string | null;
}

export interface RemoteInstallCache {
  /** Absolute path to a usable `node` binary on the remote */
  nodePath: string;
  /** Absolute path to the notecove binary on the remote */
  cliPath: string;
}

export interface EnsureRemoteNodeOptions {
  /** Install a private Node runtime without prompting when none is found. */
  autoAcceptBootstrap?: boolean;
}

export interface InstallCliOnRemoteOptions {
  sshHost: string;
  extraSSHOpts: string[];
  /** Monorepo root, if running from a checkout; null for an installed CLI with none. */
  repoRoot: string | null;
  /** Install a private Node runtime without prompting when none is found. */
  autoAcceptBootstrap?: boolean;
  /** Force reinstall even if notecove is already present on the remote. */
  force?: boolean;
}

// ─── Common locations to probe when notecove isn't on PATH ───────────────────

const COMMON_CLI_LOCATIONS = [
  '~/.local/bin/notecove',
  '~/bin/notecove',
  '/usr/local/bin/notecove',
  '~/.notecove/bin/notecove',
];

const REMOTE_INSTALL_CACHE_PATH = '~/.notecove/remote-install.json';
const NODE_BOOTSTRAP_VERSION = '20.18.1';

// ─── Version parsing ───────────────────────────────────────────────────────────

/**
 * Strip a leading 'v' and split into [major, minor, patch] integers.
 */
function parseSemver(v: string): [number, number, number] {
  const clean = v.replace(/^v/, '');
  const parts = clean.split('.').map(Number);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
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
export function sshExec(
  sshHost: string,
  extraSSHOpts: string[],
  remoteCmd: string
): Promise<string> {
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
export function scpCopy(localPath: string, remoteDest: string, scpOpts: string[]): Promise<void> {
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

/**
 * Return the last non-empty line of output.
 * Guards against profile scripts (e.g. NVM) that echo messages to stdout
 * before the actual command output.
 */
export function lastLine(output: string): string {
  return (
    output
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .at(-1) ?? ''
  );
}

// ─── Remote CLI detection ─────────────────────────────────────────────────────

/**
 * Detect notecove on the remote host.
 *
 * First tries `which notecove`. If not in PATH, probes common install locations.
 * Returns the found path and whether it's on PATH, or null if not found anywhere.
 */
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

// ─── Node.js detection ──────────────────────────────────────────────────────────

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

/**
 * Resolve the absolute path to `node` on the remote via a login shell (so NVM/nodenv
 * managed installs are found), or null if none is on PATH.
 */
export async function findRemoteNodePath(
  sshHost: string,
  extraSSHOpts: string[]
): Promise<string | null> {
  const output = await sshExec(
    sshHost,
    extraSSHOpts,
    "bash -l -c 'which node 2>/dev/null || echo MISSING'"
  );
  const result = lastLine(output);
  return result && result !== 'MISSING' ? result : null;
}

// ─── Remote CLI installation ──────────────────────────────────────────────────

/** Remote install path constants */
const REMOTE_CLI_BASE = '~/.notecove/cli';
const REMOTE_BIN_DIR = '~/.local/bin';

function remoteCliReleasePaths(version: string): {
  releasesDir: string;
  versionDir: string;
  currentLink: string;
  remoteBinaryPath: string;
} {
  const releasesDir = `${REMOTE_CLI_BASE}/releases`;
  const versionDir = `${REMOTE_CLI_BASE}/versions/${version}`;
  const currentLink = `${REMOTE_CLI_BASE}/current`;
  return { releasesDir, versionDir, currentLink, remoteBinaryPath: `${currentLink}/notecove` };
}

/**
 * Install or upgrade the notecove CLI on the remote host by shipping the prebuilt SEA
 * `notecove` binary (resolved via `resolveTarballPath`, the same headless-release
 * tarball `install-headless` deploys) — no remote Node.js dependency.
 *
 * Install layout, mirroring `orchestrate.ts`'s headless-daemon deploy:
 *   ~/.notecove/cli/versions/{version}/  (extracted release — binary + node_modules)
 *   ~/.notecove/cli/current              (symlink → the active version dir)
 *   ~/.local/bin/notecove                (symlink → current/notecove)
 */
export async function installRemoteCli(opts: InstallRemoteCliOptions): Promise<void> {
  const { sshHost, extraSSHOpts, repoRoot } = opts;
  const scpOpts = translateSshOptsForScp(extraSSHOpts);

  // Probed inline (not via headless-install/detect-remote-platform.ts's
  // detectRemotePlatform) to avoid a circular import: that module already imports
  // sshExec/lastLine/nodeBootstrapTarget from this one.
  const unameS = lastLine(await sshExec(sshHost, extraSSHOpts, 'uname -s')).toLowerCase();
  const unameM = lastLine(await sshExec(sshHost, extraSSHOpts, 'uname -m'));
  const { platform, arch } = nodeBootstrapTarget(unameS, unameM) as RemotePlatform;
  if (arch !== 'x64' && arch !== 'arm64') {
    // Unreachable given nodeBootstrapTarget's return type; cast to satisfy TypeScript.
    throw new Error(`Unsupported remote architecture: ${arch as string}`);
  }
  const target: RemotePlatform = { platform, arch };

  const tarballPath = await resolveTarballPath({
    binaryPath: undefined,
    repoRoot,
    version: CLI_VERSION,
    target,
  });

  const { releasesDir, versionDir, currentLink, remoteBinaryPath } =
    remoteCliReleasePaths(CLI_VERSION);
  const remoteTarballPath = `${releasesDir}/${CLI_VERSION}-${platformArchKey(target)}.tar.gz`;

  // IMPORTANT: do NOT double-quote ~ in SSH remote commands — bash does not expand ~ inside "..."
  await sshExec(sshHost, extraSSHOpts, `mkdir -p ${releasesDir} ${versionDir}`);
  await scpCopy(tarballPath, `${sshHost}:${remoteTarballPath}`, scpOpts);
  await sshExec(sshHost, extraSSHOpts, `tar -xzf ${remoteTarballPath} -C ${versionDir}`);
  await sshExec(
    sshHost,
    extraSSHOpts,
    `chmod +x ${versionDir}/notecove && ln -sfn ${versionDir} ${currentLink} && ` +
      `mkdir -p ${REMOTE_BIN_DIR} && ln -sf ${remoteBinaryPath} ${REMOTE_BIN_DIR}/notecove`
  );

  try {
    await sshExec(sshHost, extraSSHOpts, `${remoteBinaryPath} --version`);
  } catch {
    throw new Error(
      `notecove install failed: could not run ${remoteBinaryPath} --version on remote`
    );
  }
}

// ─── Private Node.js runtime bootstrap (no sudo) ───────────────────────────────

export function nodeBootstrapTarget(
  platform: string,
  archRaw: string
): { platform: string; arch: string } {
  if (platform !== 'linux' && platform !== 'darwin') {
    throw new Error(`Unsupported remote platform for Node bootstrap: ${platform}`);
  }
  const arch = archRaw === 'x86_64' ? 'x64' : archRaw === 'aarch64' ? 'arm64' : archRaw;
  return { platform, arch };
}

/**
 * Download and install a private Node.js runtime into `~/.notecove/node-runtime` on
 * the remote, with no sudo required. Returns the absolute path to the installed
 * `node` binary.
 */
export async function bootstrapRemoteNode(
  sshHost: string,
  extraSSHOpts: string[]
): Promise<string> {
  const unameS = lastLine(await sshExec(sshHost, extraSSHOpts, 'uname -s')).toLowerCase();
  const unameM = lastLine(await sshExec(sshHost, extraSSHOpts, 'uname -m'));
  const { platform, arch } = nodeBootstrapTarget(unameS, unameM);

  const home = lastLine(await sshExec(sshHost, extraSSHOpts, 'echo $HOME'));
  const installDir = `${home}/.notecove/node-runtime`;
  const tarball = `node-v${NODE_BOOTSTRAP_VERSION}-${platform}-${arch}`;
  const url = `https://nodejs.org/dist/v${NODE_BOOTSTRAP_VERSION}/${tarball}.tar.xz`;

  await sshExec(
    sshHost,
    extraSSHOpts,
    `mkdir -p ${installDir} && curl -fsSL ${url} | tar -xJ -C ${installDir} --strip-components=1`
  );

  const nodePath = `${installDir}/bin/node`;
  try {
    await sshExec(sshHost, extraSSHOpts, `${nodePath} --version`);
  } catch {
    throw new Error(`Node bootstrap failed: could not run ${nodePath} --version on remote`);
  }
  return nodePath;
}

/**
 * Resolve a usable Node.js path on the remote, offering to install a private runtime
 * (via {@link bootstrapRemoteNode}) when none is found on PATH.
 *
 * With `autoAcceptBootstrap`, installs without prompting. Otherwise prompts
 * interactively when stdin is a TTY, and throws (rather than silently guessing)
 * when it isn't.
 */
export async function ensureRemoteNodeAvailable(
  sshHost: string,
  extraSSHOpts: string[],
  opts: EnsureRemoteNodeOptions = {}
): Promise<string> {
  const existing = await findRemoteNodePath(sshHost, extraSSHOpts);
  if (existing) return existing;

  if (opts.autoAcceptBootstrap) {
    return bootstrapRemoteNode(sshHost, extraSSHOpts);
  }

  if (!process.stdin.isTTY) {
    throw new Error(
      'No usable Node.js found on remote and stdin is not a TTY. Re-run with --yes to auto-install a private Node runtime, or install Node.js 18+ on the remote yourself.'
    );
  }

  const answer = await askQuestion(
    'No usable Node.js found on remote. Install a private Node.js runtime for notecove? [y/N] '
  );
  if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
    return bootstrapRemoteNode(sshHost, extraSSHOpts);
  }

  throw new Error(
    'Node.js is required on the remote host. Install Node.js 18+ or re-run with --yes.'
  );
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

// ─── Remote install cache ──────────────────────────────────────────────────────

/**
 * Read the cached absolute Node/CLI paths from `~/.notecove/remote-install.json` on
 * the remote. Returns null on a cache miss or unparseable content — a miss, not an
 * error, since callers always have a full-probe fallback.
 */
export async function readRemoteInstallCache(
  sshHost: string,
  extraSSHOpts: string[]
): Promise<RemoteInstallCache | null> {
  const output = await sshExec(
    sshHost,
    extraSSHOpts,
    `cat ${REMOTE_INSTALL_CACHE_PATH} 2>/dev/null || echo MISSING`
  );
  const trimmed = output.trim();
  if (!trimmed || trimmed === 'MISSING') return null;

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as Record<string, unknown>).nodePath === 'string' &&
      typeof (parsed as Record<string, unknown>).cliPath === 'string'
    ) {
      const { nodePath, cliPath } = parsed as RemoteInstallCache;
      return { nodePath, cliPath };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Shell-quote a string for safe embedding in a remote command built as a single string
 * (see `sshExec`'s doc comment on why: the remote shell re-parses one space-joined
 * string, so an unescaped `'` in resolved data — e.g. a `which`/`find`-resolved path
 * under a home directory like `/home/o'brien` — would otherwise break out of the
 * surrounding `'...'` literal instead of being written as data).
 */
function shellQuote(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

/** Write the resolved absolute Node/CLI paths to the remote install cache file. */
export async function writeRemoteInstallCache(
  sshHost: string,
  extraSSHOpts: string[],
  cache: RemoteInstallCache
): Promise<void> {
  const json = JSON.stringify(cache);
  const cacheDir = REMOTE_INSTALL_CACHE_PATH.slice(0, REMOTE_INSTALL_CACHE_PATH.lastIndexOf('/'));
  await sshExec(
    sshHost,
    extraSSHOpts,
    `mkdir -p ${cacheDir} && printf '%s' ${shellQuote(json)} > ${REMOTE_INSTALL_CACHE_PATH}`
  );
}

// ─── Fail-fast readiness check (used by `notecove link --ssh`) ────────────────

/**
 * Fail-fast check that notecove is ready to run on the remote, for `notecove link
 * --ssh` to call before spawning `sync-agent`. Never installs anything itself.
 *
 * Tries the cached paths directly first (fast — no login shell). If that fails (e.g.
 * stale cache after an upgrade moved the active Node version), falls back to a fresh
 * login-shell probe and refreshes the cache. If the probe also comes up empty, throws
 * an explicit "run notecove install-cli first" error rather than a raw exec failure.
 *
 * Both cached paths are validated, not just `cliPath`: the caller (`notecove link --ssh`)
 * invokes the remote `sync-agent` via `nodePath` explicitly rather than relying on
 * `cliPath`'s own shebang/PATH resolution, so a `nodePath` that no longer resolves must
 * also trigger the fresh-probe fallback rather than being returned as "ready".
 */
export async function ensureRemoteCliReady(
  sshHost: string,
  extraSSHOpts: string[]
): Promise<RemoteInstallCache> {
  const cached = await readRemoteInstallCache(sshHost, extraSSHOpts);
  if (cached) {
    try {
      await sshExec(sshHost, extraSSHOpts, `${cached.cliPath} --version`);
      await sshExec(sshHost, extraSSHOpts, `${cached.nodePath} --version`);
      return cached;
    } catch {
      // Stale cache — fall through to a fresh probe below.
    }
  }

  const cliInfo = await findRemoteCli(sshHost, extraSSHOpts);
  const nodePath = await findRemoteNodePath(sshHost, extraSSHOpts);

  if (!cliInfo || !nodePath) {
    throw new Error(
      `notecove not found on remote host ${sshHost}. Run "notecove install-cli --ssh ${sshHost}" first.`
    );
  }

  const refreshed: RemoteInstallCache = { cliPath: cliInfo.path, nodePath };
  await writeRemoteInstallCache(sshHost, extraSSHOpts, refreshed);
  return refreshed;
}

// ─── `notecove install-cli` orchestrator ───────────────────────────────────────

/**
 * Find-or-install notecove and a usable Node.js on the remote, then write the
 * install cache. Backs the standalone `notecove install-cli --ssh host` command —
 * unlike `serve --install-cli`, this has no version-comparison UX; it only ensures
 * the remote is ready and caches the result.
 */
export async function installCliOnRemote(
  opts: InstallCliOnRemoteOptions
): Promise<RemoteInstallCache> {
  const { sshHost, extraSSHOpts, repoRoot, autoAcceptBootstrap, force } = opts;

  const nodePath = await ensureRemoteNodeAvailable(sshHost, extraSSHOpts, { autoAcceptBootstrap });

  const existing = await findRemoteCli(sshHost, extraSSHOpts);
  let cliPath: string;
  if (!existing || force) {
    await installRemoteCli({ sshHost, extraSSHOpts, repoRoot });
    const installed = await findRemoteCli(sshHost, extraSSHOpts);
    if (!installed) {
      throw new Error(
        `notecove install appeared to succeed but could not be located on remote ${sshHost}`
      );
    }
    cliPath = installed.path;
  } else {
    cliPath = existing.path;
  }
  const cache: RemoteInstallCache = { cliPath, nodePath };
  await writeRemoteInstallCache(sshHost, extraSSHOpts, cache);
  return cache;
}
