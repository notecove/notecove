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
 * Also runs `install-cli`'s provisioning (reusing its functions directly, not shelling
 * out to the `install-cli` subcommand) as a convenience so `notecove link --ssh host`
 * works afterward. That step is best-effort: its failure is warned about but does not
 * fail the headless-daemon install, since it isn't a hard dependency of the daemon
 * itself (design decision 3).
 */
import { readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import {
  installCliOnRemote,
  scpCopy,
  sshExec,
  translateSshOptsForScp,
} from '../lib/remote-cli-provision.js';
import { buildHeadlessRelease, resolveLocalBuildDir } from './build-release.js';
import { detectRemotePlatform, type RemotePlatform } from './detect-remote-platform.js';
import { ensureRemoteProfileExists } from './ensure-profile.js';
import { generateLaunchdPlist, generateSystemdUnit } from './generate-service-unit.js';
import { packageHeadlessRelease } from './package-release.js';

const REMOTE_BASE = '~/.notecove/headless';

export interface InstallHeadlessOptions {
  sshHost: string;
  extraSSHOpts: string[];
  /** Monorepo root, used to resolve the version and the local release build dir. */
  repoRoot: string;
  /** Passed through to `installCliOnRemote`'s convenience provisioning step. */
  localBundleDir: string;
  /** Profile id for the daemon's `--profile`. Defaults to 'default'. */
  profile?: string;
  autoAcceptBootstrap?: boolean;
  /**
   * Skip build-on-demand resolution and ship this pre-built release dir or `.tar.gz`
   * as-is (dev/beta-build escape hatch; see plans/install-headless/PLAN.md design
   * decision 5).
   */
  binaryPath?: string;
}

export interface InstallHeadlessResult {
  platform: RemotePlatform;
  version: string;
  remoteBinaryPath: string;
  remoteDataDir: string;
}

export function readDesktopPackageVersion(repoRoot: string): string {
  const pkg = JSON.parse(
    readFileSync(join(repoRoot, 'packages', 'desktop', 'package.json'), 'utf-8')
  ) as { version: string };
  return pkg.version;
}

function isTarballPath(path: string): boolean {
  return path.endsWith('.tar.gz') || path.endsWith('.tgz');
}

/**
 * Resolves the local `.tar.gz` to ship. Without `binaryPath`, resolves (or builds on
 * demand) the release dir and packages it. With `binaryPath`, ships a pre-built
 * tarball as-is, or packages a pre-built release dir as-is — either way skipping
 * `resolveLocalBuildDir`/`buildHeadlessRelease` entirely.
 */
async function resolveTarballPath(
  binaryPath: string | undefined,
  repoRoot: string,
  version: string,
  target: RemotePlatform
): Promise<string> {
  if (binaryPath && isTarballPath(binaryPath)) {
    return binaryPath;
  }

  const defaultTarballPath = join(
    tmpdir(),
    `notecove-headless-${version}-${target.platform}-${target.arch}.tar.gz`
  );

  const releaseDir = binaryPath
    ? binaryPath
    : (resolveLocalBuildDir(repoRoot, version, target) ??
      (await buildHeadlessRelease(repoRoot, version, target)));
  await packageHeadlessRelease(releaseDir, defaultTarballPath);
  return defaultTarballPath;
}

export async function installHeadlessOnRemote(
  opts: InstallHeadlessOptions
): Promise<InstallHeadlessResult> {
  const { sshHost, extraSSHOpts, repoRoot, localBundleDir, autoAcceptBootstrap } = opts;
  const profile = opts.profile ?? 'default';

  const target = await detectRemotePlatform(sshHost, extraSSHOpts);
  const version = readDesktopPackageVersion(repoRoot);

  const tarballPath = await resolveTarballPath(opts.binaryPath, repoRoot, version, target);

  const releasesDir = `${REMOTE_BASE}/releases`;
  const versionDir = `${REMOTE_BASE}/versions/${version}`;
  const currentLink = `${REMOTE_BASE}/current`;
  const dataDir = `${REMOTE_BASE}/data`;
  const remoteBinaryPath = `${currentLink}/notecove-headless`;
  const remoteTarballPath = `${releasesDir}/${version}-${target.platform}-${target.arch}.tar.gz`;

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

  // systemd's ExecStart= and launchd's ProgramArguments are parsed directly by the
  // service manager, never through a shell — unlike every other path here, which goes
  // through sshExec's `ssh host "<cmd>"` and so gets real shell `~` expansion, a literal
  // "~" baked into the unit/plist is never expanded and the service fails to start.
  const remoteHome = (await sshExec(sshHost, extraSSHOpts, 'echo $HOME')).trim();
  const absoluteBinaryPath = remoteBinaryPath.replace(/^~/, remoteHome);
  const absoluteDataDir = dataDir.replace(/^~/, remoteHome);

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

  try {
    await installCliOnRemote({ sshHost, extraSSHOpts, localBundleDir, autoAcceptBootstrap });
  } catch (err) {
    console.warn(
      `Warning: notecove install-cli step failed (headless daemon is installed regardless): ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }

  return { platform: target, version, remoteBinaryPath, remoteDataDir: dataDir };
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
