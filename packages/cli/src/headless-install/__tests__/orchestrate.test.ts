/**
 * Mocks the SSH/scp boundary (and the separate `installCliOnRemote` orchestrator) and
 * exercises the real `resolveLocalBuildDir` / `packageHeadlessRelease` /
 * `generateSystemdUnit` / `generateLaunchdPlist` against a fixture local release dir, so
 * the only things not actually run are the remote side and `detectRemotePlatform`
 * (which needs a real SSH connection).
 */
import { mkdirSync, mkdtempSync, writeFileSync, chmodSync, rmSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

jest.mock('../detect-remote-platform.js', () => ({
  detectRemotePlatform: jest.fn(),
}));
jest.mock('../../lib/remote-cli-provision.js', () => {
  const actual = jest.requireActual<typeof import('../../lib/remote-cli-provision.js')>(
    '../../lib/remote-cli-provision.js'
  );
  return {
    ...actual,
    sshExec: jest.fn(),
    scpCopy: jest.fn(),
    installCliOnRemote: jest.fn(),
  };
});
jest.mock('../../version.js', () => ({ CLI_VERSION: '9.9.9' }));
jest.mock('../download-release.js', () => ({
  downloadHeadlessRelease: jest.fn(),
  defaultHeadlessCacheDir: jest.fn(() => '/fake/headless-cache'),
}));

import { installHeadlessOnRemote } from '../orchestrate.js';
import { detectRemotePlatform } from '../detect-remote-platform.js';
import { generateSystemdUnit } from '../generate-service-unit.js';
import { sshExec, scpCopy, installCliOnRemote } from '../../lib/remote-cli-provision.js';
import * as buildReleaseModule from '../build-release.js';
import { downloadHeadlessRelease } from '../download-release.js';

const mockDetect = detectRemotePlatform as jest.Mock;
const mockSshExec = sshExec as jest.Mock;
const mockScpCopy = scpCopy as jest.Mock;
const mockInstallCliOnRemote = installCliOnRemote as jest.Mock;
const mockDownloadHeadlessRelease = downloadHeadlessRelease as jest.Mock;

const createdDirs: string[] = [];

function buildFixtureRepoRoot(version: string, platform: string, arch: string): string {
  const repoRoot = mkdtempSync(join(tmpdir(), 'nc-install-headless-'));
  createdDirs.push(repoRoot);
  mkdirSync(join(repoRoot, 'packages', 'desktop'), { recursive: true });
  writeFileSync(join(repoRoot, 'packages', 'desktop', 'package.json'), JSON.stringify({ version }));
  // Mirrors the real build scripts: headless-sea-linux-build.sh nests its output under
  // run/ (for its own bare-container smoke-test step), build-headless-sea.ts's darwin
  // path does not.
  const base = join(repoRoot, 'headless-release', version, `${platform}-${arch}`);
  const releaseDir = platform === 'linux' ? join(base, 'run') : base;
  mkdirSync(releaseDir, { recursive: true });
  const binPath = join(releaseDir, 'notecove-headless');
  writeFileSync(binPath, '#!/bin/sh\necho fake\n');
  chmodSync(binPath, 0o755);
  return repoRoot;
}

describe('installHeadlessOnRemote', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSshExec.mockImplementation((_host: string, _opts: string[], cmd: string) => {
      if (cmd === 'echo $HOME') return Promise.resolve('/home/testuser');
      return Promise.resolve('');
    });
    mockScpCopy.mockResolvedValue(undefined);
    mockInstallCliOnRemote.mockResolvedValue({
      cliPath: '/remote/notecove',
    });
    mockDownloadHeadlessRelease.mockResolvedValue(null);
  });

  afterEach(() => {
    while (createdDirs.length) {
      const dir = createdDirs.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('installs on a fresh linux/x64 remote: packages, ships, extracts, writes a systemd unit, and enables it', async () => {
    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'linux', 'x64');

    const result = await installHeadlessOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot,
    });

    expect(result).toEqual({
      platform: { platform: 'linux', arch: 'x64' },
      version: '9.9.9',
      remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
      remoteDataDir: '~/.notecove/headless/data',
      profile: 'default',
    });

    const sshCmds = mockSshExec.mock.calls.map((c) => c[2] as string);
    expect(
      sshCmds.some((c) => c.includes('mkdir -p') && c.includes('~/.notecove/headless/releases'))
    ).toBe(true);
    expect(
      sshCmds.some(
        (c) => c.startsWith('tar -xzf') && c.includes('~/.notecove/headless/versions/9.9.9')
      )
    ).toBe(true);
    expect(sshCmds).toContain('chmod +x ~/.notecove/headless/versions/9.9.9/notecove-headless');
    expect(sshCmds).toContain('chmod +x ~/.notecove/headless/versions/9.9.9/notecove');
    const chmodNotecoveIdx = sshCmds.indexOf(
      'chmod +x ~/.notecove/headless/versions/9.9.9/notecove'
    );
    const symlinkIdx = sshCmds.indexOf(
      'mkdir -p ~/.local/bin && ln -sfn ~/.notecove/headless/current/notecove ~/.local/bin/notecove'
    );
    expect(chmodNotecoveIdx).toBeGreaterThanOrEqual(0);
    expect(symlinkIdx).toBeGreaterThan(chmodNotecoveIdx);
    expect(sshCmds.some((c) => c.includes('systemctl --user stop notecove-headless'))).toBe(true);
    expect(sshCmds).toContain(
      'ln -sfn ~/.notecove/headless/versions/9.9.9 ~/.notecove/headless/current'
    );
    expect(
      sshCmds.some((c) =>
        c.includes(
          'systemctl --user daemon-reload && systemctl --user enable --now notecove-headless'
        )
      )
    ).toBe(true);
    expect(sshCmds.some((c) => c.includes('loginctl enable-linger $USER'))).toBe(true);
    expect(sshCmds.some((c) => c.includes('launchctl'))).toBe(false);

    const writeCmd = sshCmds.find((c) => c.includes('systemd/user/notecove-headless.service'));
    expect(writeCmd).toBeDefined();
    const b64Match = writeCmd!.match(/printf '%s' '([^']+)' \| base64 -d/);
    expect(b64Match).not.toBeNull();
    const written = Buffer.from(b64Match![1], 'base64').toString('utf-8');
    expect(written).toBe(
      generateSystemdUnit({
        binaryPath: '/home/testuser/.notecove/headless/current/notecove-headless',
        dataDir: '/home/testuser/.notecove/headless/data',
        profile: 'default',
      })
    );

    expect(mockScpCopy).toHaveBeenCalledTimes(1);
    const [localTarball, remoteDest] = mockScpCopy.mock.calls[0] as [string, string, string[]];
    expect(remoteDest).toBe('user@host:~/.notecove/headless/releases/9.9.9-linux-x64.tar.gz');
    expect(existsSync(localTarball)).toBe(true);

    expect(sshCmds).toContain(
      'mkdir -p ~/.local/bin && ln -sfn ~/.notecove/headless/current/notecove ~/.local/bin/notecove'
    );
    expect(mockInstallCliOnRemote).not.toHaveBeenCalled();
  });

  it("symlinks the deployed release's notecove binary into ~/.local/bin instead of calling installCliOnRemote (no second tarball resolution/transfer)", async () => {
    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'linux', 'x64');

    await installHeadlessOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot,
    });

    const sshCmds = mockSshExec.mock.calls.map((c) => c[2] as string);
    expect(sshCmds).toContain(
      'mkdir -p ~/.local/bin && ln -sfn ~/.notecove/headless/current/notecove ~/.local/bin/notecove'
    );
    expect(mockInstallCliOnRemote).not.toHaveBeenCalled();
  });

  it('writes the systemd unit with an absolute binary/data-dir path, not a literal ~ (systemd never shell-expands ExecStart)', async () => {
    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    mockSshExec.mockImplementation((_host: string, _opts: string[], cmd: string) => {
      if (cmd === 'echo $HOME') return Promise.resolve('/home/testuser\n');
      return Promise.resolve('');
    });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'linux', 'x64');

    await installHeadlessOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot,
    });

    const sshCmds = mockSshExec.mock.calls.map((c) => c[2] as string);
    const writeCmd = sshCmds.find((c) => c.includes('systemd/user/notecove-headless.service'));
    expect(writeCmd).toBeDefined();
    const b64Match = writeCmd!.match(/printf '%s' '([^']+)' \| base64 -d/);
    const written = Buffer.from(b64Match![1], 'base64').toString('utf-8');
    expect(written).toContain(
      'ExecStart="/home/testuser/.notecove/headless/current/notecove-headless"'
    );
    expect(written).not.toContain('~');
  });

  it('writes the launchd plist with an absolute binary/data-dir path, not a literal ~ (launchd never shell-expands ProgramArguments)', async () => {
    mockDetect.mockResolvedValue({ platform: 'darwin', arch: 'arm64' });
    mockSshExec.mockImplementation((_host: string, _opts: string[], cmd: string) => {
      if (cmd === 'echo $HOME') return Promise.resolve('/Users/testuser\n');
      return Promise.resolve('');
    });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'darwin', 'arm64');

    await installHeadlessOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot,
    });

    const sshCmds = mockSshExec.mock.calls.map((c) => c[2] as string);
    const writeCmd = sshCmds.find((c) => c.includes('LaunchAgents/com.notecove.headless.plist'));
    expect(writeCmd).toBeDefined();
    const b64Match = writeCmd!.match(/printf '%s' '([^']+)' \| base64 -d/);
    const written = Buffer.from(b64Match![1], 'base64').toString('utf-8');
    expect(written).toContain(
      '<string>/Users/testuser/.notecove/headless/current/notecove-headless</string>'
    );
    expect(written).toContain('<string>/Users/testuser/.notecove/headless/data</string>');
    expect(written).not.toContain('~');
  });

  it('ensures the configured profile exists on the remote before enabling the service', async () => {
    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'linux', 'x64');

    await installHeadlessOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot,
      profile: 'work',
    });

    const sshCmds = mockSshExec.mock.calls.map((c) => c[2] as string);
    const readIdx = sshCmds.findIndex(
      (c) => c.includes('cat') && c.includes('~/.notecove/headless/data/profiles.json')
    );
    const enableIdx = sshCmds.findIndex((c) => c.includes('systemctl --user enable --now'));
    expect(readIdx).toBeGreaterThanOrEqual(0);
    expect(enableIdx).toBeGreaterThan(readIdx);

    const writeCmd = sshCmds.find(
      (c, i) => i > readIdx && c.includes('~/.notecove/headless/data/profiles.json')
    );
    expect(writeCmd).toBeDefined();
    const b64Match = writeCmd!.match(/printf '%s' '([^']+)' \| base64 -d/);
    const written = JSON.parse(Buffer.from(b64Match![1], 'base64').toString('utf-8')) as {
      profiles: { name: string }[];
    };
    expect(written.profiles.map((p) => p.name)).toEqual(['work']);
  });

  it('installs on a darwin/arm64 remote using a launchd plist instead of systemd', async () => {
    mockDetect.mockResolvedValue({ platform: 'darwin', arch: 'arm64' });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'darwin', 'arm64');

    await installHeadlessOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot,
    });

    const sshCmds = mockSshExec.mock.calls.map((c) => c[2] as string);
    expect(sshCmds.some((c) => c.includes('launchctl bootout'))).toBe(true);
    expect(sshCmds.some((c) => c.includes('LaunchAgents/com.notecove.headless.plist'))).toBe(true);
    expect(
      sshCmds.some(
        (c) =>
          c.includes('launchctl bootstrap gui/$(id -u)') &&
          c.includes('launchctl enable gui/$(id -u)/com.notecove.headless')
      )
    ).toBe(true);
    expect(sshCmds.some((c) => c.includes('systemctl'))).toBe(false);
    expect(sshCmds.some((c) => c.includes('loginctl'))).toBe(false);
  });

  it('re-running against an already-installed remote uploads the new version and swaps the symlink without deleting old versions', async () => {
    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'linux', 'x64');

    await installHeadlessOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot,
    });

    const sshCmds = mockSshExec.mock.calls.map((c) => c[2] as string);
    expect(sshCmds.some((c) => c.includes('~/.notecove/headless/versions/9.9.9'))).toBe(true);
    expect(sshCmds).toContain(
      'ln -sfn ~/.notecove/headless/versions/9.9.9 ~/.notecove/headless/current'
    );
    expect(sshCmds.some((c) => /\brm\b/.test(c))).toBe(false);
  });

  it('ships a pre-built release dir as-is via --binary, skipping build-on-demand resolution', async () => {
    const resolveSpy = jest.spyOn(buildReleaseModule, 'resolveLocalBuildDir');
    const buildSpy = jest.spyOn(buildReleaseModule, 'buildHeadlessRelease');

    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'linux', 'x64');
    const customDir = mkdtempSync(join(tmpdir(), 'nc-custom-binary-'));
    createdDirs.push(customDir);
    const binPath = join(customDir, 'notecove-headless');
    writeFileSync(binPath, '#!/bin/sh\necho custom\n');
    chmodSync(binPath, 0o755);

    await installHeadlessOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot,
      binaryPath: customDir,
    });

    expect(resolveSpy).not.toHaveBeenCalled();
    expect(buildSpy).not.toHaveBeenCalled();
    expect(mockScpCopy).toHaveBeenCalledTimes(1);
    const [localTarball] = mockScpCopy.mock.calls[0] as [string, string, string[]];
    expect(existsSync(localTarball)).toBe(true);

    resolveSpy.mockRestore();
    buildSpy.mockRestore();
  });

  it('ships a pre-built tarball as-is via --binary, skipping local packaging entirely', async () => {
    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'linux', 'x64');
    const prebuiltTarball = join(repoRoot, 'my-custom-build.tar.gz');
    writeFileSync(prebuiltTarball, 'not a real tarball, just needs to exist for this test');

    await installHeadlessOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot,
      binaryPath: prebuiltTarball,
    });

    expect(mockScpCopy).toHaveBeenCalledTimes(1);
    const [localTarball] = mockScpCopy.mock.calls[0] as [string, string, string[]];
    expect(localTarball).toBe(prebuiltTarball);
  });

  it('downloads a published release and installs it when there is no repo checkout at all', async () => {
    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    const downloadedDir = mkdtempSync(join(tmpdir(), 'nc-downloaded-release-'));
    createdDirs.push(downloadedDir);
    const binPath = join(downloadedDir, 'notecove-headless');
    writeFileSync(binPath, '#!/bin/sh\necho downloaded\n');
    chmodSync(binPath, 0o755);
    mockDownloadHeadlessRelease.mockResolvedValue(downloadedDir);

    const resolveSpy = jest.spyOn(buildReleaseModule, 'resolveLocalBuildDir');
    const buildSpy = jest.spyOn(buildReleaseModule, 'buildHeadlessRelease');

    const result = await installHeadlessOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot: null,
    });

    expect(result.version).toBe('9.9.9');
    expect(mockDownloadHeadlessRelease).toHaveBeenCalledWith('/fake/headless-cache', '9.9.9', {
      platform: 'linux',
      arch: 'x64',
    });
    expect(resolveSpy).not.toHaveBeenCalled();
    expect(buildSpy).not.toHaveBeenCalled();
    expect(mockScpCopy).toHaveBeenCalledTimes(1);

    resolveSpy.mockRestore();
    buildSpy.mockRestore();
  });

  it('prefers the local build-dir cache over downloading when a repo checkout has one already', async () => {
    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'linux', 'x64');

    await installHeadlessOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot,
    });

    expect(mockDownloadHeadlessRelease).not.toHaveBeenCalled();
  });

  it('falls back to downloading when in a repo checkout with no local build-dir cache, without building on demand', async () => {
    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    // A repo checkout with no headless-release/ at all — resolveLocalBuildDir must miss.
    const repoRoot = mkdtempSync(join(tmpdir(), 'nc-repo-no-local-cache-'));
    createdDirs.push(repoRoot);
    const downloadedDir = mkdtempSync(join(tmpdir(), 'nc-downloaded-release-'));
    createdDirs.push(downloadedDir);
    const binPath = join(downloadedDir, 'notecove-headless');
    writeFileSync(binPath, '#!/bin/sh\necho downloaded\n');
    chmodSync(binPath, 0o755);
    mockDownloadHeadlessRelease.mockResolvedValue(downloadedDir);

    const buildSpy = jest.spyOn(buildReleaseModule, 'buildHeadlessRelease');

    const result = await installHeadlessOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot,
    });

    expect(result.version).toBe('9.9.9');
    expect(mockDownloadHeadlessRelease).toHaveBeenCalledWith('/fake/headless-cache', '9.9.9', {
      platform: 'linux',
      arch: 'x64',
    });
    expect(buildSpy).not.toHaveBeenCalled();
    expect(mockScpCopy).toHaveBeenCalledTimes(1);

    buildSpy.mockRestore();
  });

  it('throws a clear --binary error when there is no repo checkout and no download is available', async () => {
    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    mockDownloadHeadlessRelease.mockResolvedValue(null);

    await expect(
      installHeadlessOnRemote({
        sshHost: 'user@host',
        extraSSHOpts: [],
        repoRoot: null,
      })
    ).rejects.toThrow(/--binary/);
    expect(mockScpCopy).not.toHaveBeenCalled();
  });

  it('forwards progress milestones to onProgress when provided, without logging to console', async () => {
    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'linux', 'x64');
    const onProgress = jest.fn();
    const logSpy = jest.spyOn(console, 'log').mockImplementation();

    try {
      await installHeadlessOnRemote({
        sshHost: 'user@host',
        extraSSHOpts: [],
        repoRoot,
        onProgress,
      });

      expect(onProgress.mock.calls.flat()).toEqual([
        'Detecting remote platform for user@host…',
        'Detected linux/x64',
        'Resolving headless release 9.9.9…',
        'Deploying release to user@host…',
        'Installing systemd service…',
        'notecove-headless 9.9.9 running on user@host',
      ]);
      expect(logSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
    }
  });

  it('also forwards the best-effort symlink-failure warning to onProgress, alongside the existing console.warn', async () => {
    mockDetect.mockResolvedValue({ platform: 'darwin', arch: 'arm64' });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'darwin', 'arm64');
    mockSshExec.mockImplementation((_host: string, _opts: string[], cmd: string) => {
      if (cmd === 'echo $HOME') return Promise.resolve('/home/testuser');
      if (cmd.includes('~/.local/bin/notecove')) return Promise.reject(new Error('no such dir'));
      return Promise.resolve('');
    });
    const onProgress = jest.fn();
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation();

    try {
      await installHeadlessOnRemote({
        sshHost: 'user@host',
        extraSSHOpts: [],
        repoRoot,
        onProgress,
      });

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const warnedMessage = warnSpy.mock.calls[0]?.[0] as string;
      expect(onProgress).toHaveBeenCalledWith(warnedMessage);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("produces no console output at all when onProgress is omitted (today's behavior preserved exactly)", async () => {
    mockDetect.mockResolvedValue({ platform: 'linux', arch: 'x64' });
    const repoRoot = buildFixtureRepoRoot('9.9.9', 'linux', 'x64');
    const logSpy = jest.spyOn(console, 'log').mockImplementation();
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation();

    try {
      await installHeadlessOnRemote({
        sshHost: 'user@host',
        extraSSHOpts: [],
        repoRoot,
      });

      expect(logSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});
