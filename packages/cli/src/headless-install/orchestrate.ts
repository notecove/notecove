/**
 * Orchestrates `notecove install-headless --ssh user@host`: resolves/builds the local
 * release, ships it to the remote, swaps it into place as `~/.notecove/headless/current`,
 * and installs+enables the user-level service (systemd on Linux, launchd on macOS).
 *
 * Re-running this against an already-installed remote is the upgrade path: it uploads
 * the new version into its own `versions/{version}/` directory, stops the running
 * service, swaps the `current` symlink, and restarts — it never deletes old version
 * directories (see plans/install-headless/PLAN.md design decision 8), so there is no
 * separate "fresh install" vs. "upgrade" code path.
 *
 * The version to install is always `CLI_VERSION` (baked into every build, including an
 * installed end-user CLI with no monorepo checkout at all) — never read from a
 * checkout's `package.json`, so this works identically with or without `repoRoot`.
 * Release resolution, in order: `--binary` override → local `headless-release/` cache
 * (only possible with a `repoRoot`) → download a published release from notecove.io
 * (works with or without a `repoRoot` — this is what makes the command usable from an
 * installed CLI) → build on demand (only possible with a `repoRoot`, and only as a last
 * resort, since it needs podman/Xcode).
 *
 * Also runs `install-cli`'s provisioning (reusing its functions directly, not shelling
 * out to the `install-cli` subcommand) as a convenience so `notecove link --ssh host`
 * works afterward. That step is best-effort: its failure is warned about but does not
 * fail the headless-daemon install, since it isn't a hard dependency of the daemon
 * itself (design decision 3).
 */
import { tmpdir } from 'os';
import { join } from 'path';

import {
  installCliOnRemote,
  scpCopy,
  sshExec,
  translateSshOptsForScp,
} from '../lib/remote-cli-provision.js';
import { CLI_VERSION } from '../version.js';
import { buildHeadlessRelease, resolveLocalBuildDir } from './build-release.js';
import { detectRemotePlatform, type RemotePlatform } from './detect-remote-platform.js';
import { defaultHeadlessCacheDir, downloadHeadlessRelease } from './download-release.js';
import { ensureRemoteProfileExists } from './ensure-profile.js';
import { generateLaunchdPlist, generateSystemdUnit } from './generate-service-unit.js';
import { packageHeadlessRelease } from './package-release.js';
import { platformArchKey } from './platform-arch.js';

const REMOTE_BASE = '~/.notecove/headless';

export interface InstallHeadlessOptions {
  sshHost: string;
  extraSSHOpts: string[];
  /**
   * Monorepo root, if running from a checkout. Enables the local-build-dir cache and
   * build-on-demand fallback. `null` for an installed CLI with no checkout — resolution
   * then relies entirely on downloading a published release (or `--binary`).
   */
  repoRoot: string | null;
  /** Passed through to `installCliOnRemote`'s convenience provisioning step. */
  localBundleDir: string;
  /** Profile id for the daemon's `--profile`. Defaults to 'default'. */
  profile?: string;
  autoAcceptBootstrap?: boolean;
  /**
   * Skip all other resolution and ship this pre-built release dir or `.tar.gz` as-is
   * (dev/beta-build escape hatch; see plans/install-headless/PLAN.md design decision 5).
   */
  binaryPath?: string;
}

export interface InstallHeadlessResult {
  platform: RemotePlatform;
  version: string;
  remoteBinaryPath: string;
  remoteDataDir: string;
}

function isTarballPath(path: string): boolean {
  return path.endsWith('.tar.gz') || path.endsWith('.tgz');
}

interface ResolveTarballPathOptions {
  binaryPath: string | undefined;
  repoRoot: string | null;
  version: string;
  target: RemotePlatform;
}

/** One entry in the release-dir resolution order `resolveTarballPath` walks below. */
type ReleaseDirResolver = () => Promise<string | null>;

/**
 * Resolves the local `.tar.gz` to ship.
 *
 * With `binaryPath`, ships a pre-built tarball as-is, or packages a pre-built release
 * dir as-is — either way skipping every other resolution step. Otherwise, walks
 * `releaseDirResolvers` in order — local `headless-release/` cache (if `repoRoot`) →
 * download from notecove.io → build on demand (if `repoRoot`) — and packages whichever
 * release dir the first non-null resolver returns.
 */
async function resolveTarballPath(options: ResolveTarballPathOptions): Promise<string> {
  const { binaryPath, repoRoot, version, target } = options;

  if (binaryPath && isTarballPath(binaryPath)) {
    return binaryPath;
  }

  const defaultTarballPath = join(
    tmpdir(),
    `notecove-headless-${version}-${platformArchKey(target)}.tar.gz`
  );

  if (binaryPath) {
    await packageHeadlessRelease(binaryPath, defaultTarballPath);
    return defaultTarballPath;
  }

  const releaseDirResolvers: ReleaseDirResolver[] = [
    () => Promise.resolve(repoRoot ? resolveLocalBuildDir(repoRoot, version, target) : null),
    () => downloadHeadlessRelease(defaultHeadlessCacheDir(), version, target),
    () => (repoRoot ? buildHeadlessRelease(repoRoot, version, target) : Promise.resolve(null)),
  ];

  let releaseDir: string | null = null;
  for (const resolve of releaseDirResolvers) {
    releaseDir = await resolve();
    if (releaseDir) break;
  }

  if (!releaseDir) {
    // Only reachable with no repoRoot: resolveLocalBuildDir/buildHeadlessRelease are
    // skipped entirely, and buildHeadlessRelease itself always throws rather than
    // returning null on failure, so a repoRoot-present call never falls through here.
    throw new Error(
      `No headless release for ${target.platform}/${target.arch} at version ${version} is ` +
        `available for download, and no repo checkout was found to build one on demand. ` +
        `Pass --binary with a pre-built release directory or .tar.gz.`
    );
  }

  await packageHeadlessRelease(releaseDir, defaultTarballPath);
  return defaultTarballPath;
}

interface RemotePaths {
  releasesDir: string;
  versionDir: string;
  currentLink: string;
  dataDir: string;
  remoteBinaryPath: string;
}

function remotePaths(version: string): RemotePaths {
  const currentLink = `${REMOTE_BASE}/current`;
  return {
    releasesDir: `${REMOTE_BASE}/releases`,
    versionDir: `${REMOTE_BASE}/versions/${version}`,
    currentLink,
    dataDir: `${REMOTE_BASE}/data`,
    remoteBinaryPath: `${currentLink}/notecove-headless`,
  };
}

/**
 * Ships `tarballPath`, extracts it into its own `versions/{version}/` directory, and
 * swaps the `current` symlink to point at it — stopping the previously-running service
 * first (same code path for a fresh install and an upgrade; see module doc comment).
 * Does not touch the service unit/plist itself — see `installService`.
 */
async function deployRelease(
  sshHost: string,
  extraSSHOpts: string[],
  tarballPath: string,
  version: string,
  target: RemotePlatform,
  profile: string,
  paths: RemotePaths
): Promise<void> {
  const { releasesDir, versionDir, currentLink, dataDir } = paths;
  const remoteTarballPath = `${releasesDir}/${version}-${platformArchKey(target)}.tar.gz`;
  const scpOpts = translateSshOptsForScp(extraSSHOpts);

  await sshExec(sshHost, extraSSHOpts, `mkdir -p ${releasesDir} ${versionDir} ${dataDir}`);
  await scpCopy(tarballPath, `${sshHost}:${remoteTarballPath}`, scpOpts);
  await sshExec(sshHost, extraSSHOpts, `tar -xzf ${remoteTarballPath} -C ${versionDir}`);
  await sshExec(sshHost, extraSSHOpts, `chmod +x ${versionDir}/notecove-headless`);

  // Without this, a fresh install crash-loops: the daemon has no TTY to fall back to
  // when the named profile doesn't exist yet (see ensure-profile.ts).
  await ensureRemoteProfileExists(sshHost, extraSSHOpts, dataDir, profile);

  await stopExistingService(sshHost, extraSSHOpts, target.platform);
  await sshExec(sshHost, extraSSHOpts, `ln -sfn ${versionDir} ${currentLink}`);
}

/**
 * Writes and enables the user-level service unit (systemd on Linux, launchd on macOS)
 * pointing at the just-deployed `current` symlink.
 */
async function installService(
  sshHost: string,
  extraSSHOpts: string[],
  target: RemotePlatform,
  profile: string,
  paths: RemotePaths
): Promise<void> {
  // systemd's ExecStart= and launchd's ProgramArguments are parsed directly by the
  // service manager, never through a shell — unlike every other path here, which goes
  // through sshExec's `ssh host "<cmd>"` and so gets real shell `~` expansion, a literal
  // "~" baked into the unit/plist is never expanded and the service fails to start.
  const remoteHome = (await sshExec(sshHost, extraSSHOpts, 'echo $HOME')).trim();
  const absoluteBinaryPath = paths.remoteBinaryPath.replace(/^~/, remoteHome);
  const absoluteDataDir = paths.dataDir.replace(/^~/, remoteHome);

  if (target.platform === 'linux') {
    const unit = generateSystemdUnit({
      binaryPath: absoluteBinaryPath,
      dataDir: absoluteDataDir,
      profile,
    });
    await remoteWriteFile(
      sshHost,
      extraSSHOpts,
      '~/.config/systemd/user/notecove-headless.service',
      unit
    );
    await sshExec(
      sshHost,
      extraSSHOpts,
      'systemctl --user daemon-reload && systemctl --user enable --now notecove-headless'
    );
    // Lets the service survive logout; surface failures rather than swallowing them
    // (design decision 7 — this is required for the daemon to actually stay up).
    await sshExec(sshHost, extraSSHOpts, 'loginctl enable-linger $USER');
  } else {
    const plist = generateLaunchdPlist({
      binaryPath: absoluteBinaryPath,
      dataDir: absoluteDataDir,
      profile,
    });
    const plistPath = '~/Library/LaunchAgents/com.notecove.headless.plist';
    await remoteWriteFile(sshHost, extraSSHOpts, plistPath, plist);
    await sshExec(
      sshHost,
      extraSSHOpts,
      `launchctl bootstrap gui/$(id -u) ${plistPath} && launchctl enable gui/$(id -u)/com.notecove.headless`
    );
  }
}

export async function installHeadlessOnRemote(
  opts: InstallHeadlessOptions
): Promise<InstallHeadlessResult> {
  const { sshHost, extraSSHOpts, repoRoot, localBundleDir, autoAcceptBootstrap } = opts;
  const profile = opts.profile ?? 'default';

  const target = await detectRemotePlatform(sshHost, extraSSHOpts);
  const version = CLI_VERSION;

  const tarballPath = await resolveTarballPath({
    binaryPath: opts.binaryPath,
    repoRoot,
    version,
    target,
  });

  const paths = remotePaths(version);
  await deployRelease(sshHost, extraSSHOpts, tarballPath, version, target, profile, paths);
  await installService(sshHost, extraSSHOpts, target, profile, paths);

  try {
    await installCliOnRemote({ sshHost, extraSSHOpts, localBundleDir, autoAcceptBootstrap });
  } catch (err) {
    console.warn(
      `Warning: notecove install-cli step failed (headless daemon is installed regardless): ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }

  return {
    platform: target,
    version,
    remoteBinaryPath: paths.remoteBinaryPath,
    remoteDataDir: paths.dataDir,
  };
}

/**
 * Writes `content` to `remotePath` via a base64 round trip instead of a heredoc, so the
 * unit/plist content's own quotes, `$`, and newlines never have to survive the remote
 * shell's parsing of a single ssh argv string.
 */
async function remoteWriteFile(
  sshHost: string,
  extraSSHOpts: string[],
  remotePath: string,
  content: string
): Promise<void> {
  const remoteDir = remotePath.slice(0, remotePath.lastIndexOf('/'));
  const b64 = Buffer.from(content, 'utf-8').toString('base64');
  await sshExec(
    sshHost,
    extraSSHOpts,
    `mkdir -p ${remoteDir} && printf '%s' '${b64}' | base64 -d > ${remotePath}`
  );
}

async function stopExistingService(
  sshHost: string,
  extraSSHOpts: string[],
  platform: RemotePlatform['platform']
): Promise<void> {
  const cmd =
    platform === 'linux'
      ? 'systemctl --user stop notecove-headless 2>/dev/null; true'
      : 'launchctl bootout gui/$(id -u)/com.notecove.headless 2>/dev/null; true';
  await sshExec(sshHost, extraSSHOpts, cmd);
}
