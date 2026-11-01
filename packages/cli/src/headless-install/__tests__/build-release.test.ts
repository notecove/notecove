import { execFileSync } from 'child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

jest.mock('child_process', () => ({
  execFileSync: jest.fn(),
}));

import { resolveLocalBuildDir, buildHeadlessRelease } from '../build-release';

const mockExecFileSync = execFileSync as jest.Mock;

describe('resolveLocalBuildDir', () => {
  let repoRoot: string;

  beforeEach(() => {
    repoRoot = mkdtempSync(join(tmpdir(), 'nc-resolve-build-dir-'));
  });

  afterEach(() => {
    rmSync(repoRoot, { recursive: true, force: true });
  });

  it('returns the run/ subdirectory for a linux target (headless-sea-linux-build.sh nests its output there, for its own bare-container smoke-test step)', () => {
    const runDir = join(repoRoot, 'headless-release', '1.3.0', 'linux-x64', 'run');
    mkdirSync(runDir, { recursive: true });
    expect(resolveLocalBuildDir(repoRoot, '1.3.0', { platform: 'linux', arch: 'x64' })).toBe(
      runDir
    );
  });

  it('returns the platform-arch dir directly for a darwin target (build-headless-sea.ts has no run/ nesting)', () => {
    const dir = join(repoRoot, 'headless-release', '1.3.0', 'darwin-arm64');
    mkdirSync(dir, { recursive: true });
    expect(resolveLocalBuildDir(repoRoot, '1.3.0', { platform: 'darwin', arch: 'arm64' })).toBe(
      dir
    );
  });

  it('returns null when the release dir does not exist', () => {
    expect(resolveLocalBuildDir(repoRoot, '1.3.0', { platform: 'linux', arch: 'x64' })).toBeNull();
  });
});

describe('buildHeadlessRelease', () => {
  let repoRoot: string;

  beforeEach(() => {
    jest.resetAllMocks();
    repoRoot = mkdtempSync(join(tmpdir(), 'nc-build-release-'));
  });

  afterEach(() => {
    rmSync(repoRoot, { recursive: true, force: true });
  });

  function fakeBuildOutput(version: string, platform: string, arch: string): string {
    const base = join(repoRoot, 'headless-release', version, `${platform}-${arch}`);
    const dir = platform === 'linux' ? join(base, 'run') : base;
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  it('builds a darwin/arm64 target natively on a darwin/arm64 host', async () => {
    const expected = fakeBuildOutput('1.3.0', 'darwin', 'arm64');
    const result = await buildHeadlessRelease(
      repoRoot,
      '1.3.0',
      { platform: 'darwin', arch: 'arm64' },
      'darwin',
      'arm64'
    );

    expect(result).toBe(expected);
    expect(mockExecFileSync).toHaveBeenCalledWith(
      'pnpm',
      ['run', 'build:headless-sea', '--', '--target-arch', 'arm64'],
      expect.objectContaining({ cwd: join(repoRoot, 'packages', 'desktop') })
    );
  });

  it('refuses to build a darwin target from a non-darwin host, without shelling out', async () => {
    await expect(
      buildHeadlessRelease(repoRoot, '1.3.0', { platform: 'darwin', arch: 'arm64' }, 'linux', 'x64')
    ).rejects.toThrow(/Cannot build a macOS headless release/i);
    expect(mockExecFileSync).not.toHaveBeenCalled();
  });

  it('refuses a darwin/x64 target even on a darwin host, without shelling out', async () => {
    await expect(
      buildHeadlessRelease(
        repoRoot,
        '1.3.0',
        { platform: 'darwin', arch: 'x64' },
        'darwin',
        'arm64'
      )
    ).rejects.toThrow(/macOS x64/i);
    expect(mockExecFileSync).not.toHaveBeenCalled();
  });

  it('builds a linux/x64 target via the per-arch container script when podman is available', async () => {
    const expected = fakeBuildOutput('1.3.0', 'linux', 'x64');
    mockExecFileSync.mockImplementation((cmd: string) => {
      if (cmd === 'podman') return Buffer.from('podman version 5.0.0');
      return Buffer.from('');
    });

    const result = await buildHeadlessRelease(
      repoRoot,
      '1.3.0',
      { platform: 'linux', arch: 'x64' },
      'darwin',
      'arm64'
    );

    expect(result).toBe(expected);
    expect(mockExecFileSync).toHaveBeenCalledWith('podman', ['--version'], expect.anything());
    expect(mockExecFileSync).toHaveBeenCalledWith(
      'bash',
      ['scripts/headless-sea-linux-build.sh', 'x64'],
      expect.objectContaining({ cwd: repoRoot })
    );
  });

  it('fails with a clear podman-missing error for a linux target', async () => {
    mockExecFileSync.mockImplementation((cmd: string) => {
      if (cmd === 'podman') throw new Error('ENOENT');
      throw new Error('should not reach the build script');
    });

    await expect(
      buildHeadlessRelease(
        repoRoot,
        '1.3.0',
        { platform: 'linux', arch: 'arm64' },
        'darwin',
        'arm64'
      )
    ).rejects.toThrow(/podman/i);
  });

  it('throws if the build appears to succeed but no output directory is produced', async () => {
    mockExecFileSync.mockReturnValue(Buffer.from(''));
    await expect(
      buildHeadlessRelease(
        repoRoot,
        '1.3.0',
        { platform: 'darwin', arch: 'arm64' },
        'darwin',
        'arm64'
      )
    ).rejects.toThrow(/no release directory/i);
  });
});
