/**
 * Tests for the `notecove install-headless` command: `findRepoRoot`'s directory-walk,
 * flag wiring, and the action handler's delegation to `installHeadlessOnRemote` (whose
 * own behavior is covered by `headless-install/__tests__/orchestrate.test.ts`).
 */
jest.mock('../../headless-install/orchestrate.js', () => ({
  installHeadlessOnRemote: jest.fn(),
}));

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { installHeadlessCommand, findRepoRoot } from '../install-headless.js';
import { installHeadlessOnRemote } from '../../headless-install/orchestrate.js';

const mockInstallHeadlessOnRemote = installHeadlessOnRemote as jest.Mock;

describe('findRepoRoot', () => {
  let repoRoot: string;
  let searchDir: string;

  beforeEach(() => {
    repoRoot = mkdtempSync(join(tmpdir(), 'nc-repo-root-'));
    writeFileSync(join(repoRoot, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
    searchDir = join(repoRoot, 'packages', 'cli', 'dist');
    mkdirSync(searchDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(repoRoot, { recursive: true, force: true });
  });

  it('walks up from the given dir to find pnpm-workspace.yaml', () => {
    expect(findRepoRoot(searchDir)).toBe(repoRoot);
  });

  it('throws when no pnpm-workspace.yaml is found above the given dir', () => {
    const outside = mkdtempSync(join(tmpdir(), 'nc-no-repo-root-'));
    try {
      expect(() => findRepoRoot(outside)).toThrow(/Cannot locate repo root/i);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe('installHeadlessCommand flag wiring', () => {
  it('requires --ssh', () => {
    const opt = installHeadlessCommand.options.find((o) => o.long === '--ssh');
    expect(opt?.required).toBe(true);
  });

  it('exposes --ssh-opts, --profile, --profile-id, and --binary', () => {
    const optNames = installHeadlessCommand.options.map((o) => o.long);
    expect(optNames).toContain('--ssh-opts');
    expect(optNames).toContain('--profile');
    expect(optNames).toContain('--profile-id');
    expect(optNames).not.toContain('--yes');
    expect(optNames).toContain('--binary');
  });

  it('leaves --profile with no baked-in Commander default, so the handler can tell "not passed" apart from "--profile default"', () => {
    const profileOpt = installHeadlessCommand.options.find((o) => o.long === '--profile');
    expect(profileOpt?.defaultValue).toBeUndefined();
  });
});

describe('installHeadlessCommand action', () => {
  let logSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
  let exitSpy: jest.SpyInstance;
  let repoRoot: string;
  let originalArgv1: string | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    repoRoot = mkdtempSync(join(tmpdir(), 'nc-install-headless-cmd-'));
    writeFileSync(join(repoRoot, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
    const entryDir = join(repoRoot, 'packages', 'cli', 'dist');
    mkdirSync(entryDir, { recursive: true });
    originalArgv1 = process.argv[1];
    process.argv[1] = join(entryDir, 'index.js');
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => undefined as never);
  });

  afterEach(() => {
    if (originalArgv1 !== undefined) process.argv[1] = originalArgv1;
    rmSync(repoRoot, { recursive: true, force: true });
    logSpy.mockRestore();
    errorSpy.mockRestore();
    exitSpy.mockRestore();
  });

  it('calls installHeadlessOnRemote with the resolved repo root/bundle dir and reports success', async () => {
    mockInstallHeadlessOnRemote.mockResolvedValue({
      platform: { platform: 'linux', arch: 'x64' },
      version: '1.3.0',
      remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
      remoteDataDir: '~/.notecove/headless/data',
      profile: 'default',
    });

    await installHeadlessCommand.parseAsync(['--ssh', 'user@host'], { from: 'user' });

    expect(mockInstallHeadlessOnRemote).toHaveBeenCalledWith({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot,
      profile: 'default',
      binaryPath: undefined,
    });
    expect(exitSpy).not.toHaveBeenCalled();
    expect(logSpy.mock.calls.flat().join('\n')).toContain('notecove link --ssh user@host');
  });

  it('prints a line telling the user how to authorize the CLI on the remote', async () => {
    mockInstallHeadlessOnRemote.mockResolvedValue({
      platform: { platform: 'linux', arch: 'x64' },
      version: '1.3.0',
      remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
      remoteDataDir: '~/.notecove/headless/data',
      profile: 'default',
    });

    await installHeadlessCommand.parseAsync(['--ssh', 'user@host'], { from: 'user' });

    const output = logSpy.mock.calls.flat().join('\n');
    expect(output).toMatch(/on the remote/);
    expect(output).toMatch(/notecove init .*--token-file/);
    expect(output).toContain('--profile default');
    expect(output).toContain('~/.notecove/headless/data/cli-auth-token');
  });

  it('passes --profile through', async () => {
    mockInstallHeadlessOnRemote.mockResolvedValue({
      platform: { platform: 'darwin', arch: 'arm64' },
      version: '1.3.0',
      remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
      remoteDataDir: '~/.notecove/headless/data',
      profile: 'work',
    });

    await installHeadlessCommand.parseAsync(['--ssh', 'user@host', '--profile', 'work'], {
      from: 'user',
    });

    const call = mockInstallHeadlessOnRemote.mock.calls[0]?.[0];
    expect(call).toEqual(expect.objectContaining({ profile: 'work' }));
    expect(call).not.toHaveProperty('autoAcceptBootstrap');
    expect(logSpy.mock.calls.flat().join('\n')).toContain('--profile work');
  });

  it('passes --profile-id through, without also sending a default profile name', async () => {
    mockInstallHeadlessOnRemote.mockResolvedValue({
      platform: { platform: 'darwin', arch: 'arm64' },
      version: '1.3.0',
      remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
      remoteDataDir: '~/.notecove/headless/data',
      profile: 'resolved-profile',
    });

    await installHeadlessCommand.parseAsync(['--ssh', 'user@host', '--profile-id', 'abc123'], {
      from: 'user',
    });

    const call = mockInstallHeadlessOnRemote.mock.calls[0]?.[0];
    expect(call).toEqual(expect.objectContaining({ profileId: 'abc123', profile: undefined }));
  });

  it('errors and exits non-zero when --profile and --profile-id are both given, without calling installHeadlessOnRemote', async () => {
    await installHeadlessCommand.parseAsync(
      ['--ssh', 'user@host', '--profile', 'work', '--profile-id', 'abc123'],
      { from: 'user' }
    );

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy.mock.calls.flat().join('\n')).toContain('--profile and --profile-id');
    expect(mockInstallHeadlessOnRemote).not.toHaveBeenCalled();
  });

  it('passes --binary through as binaryPath', async () => {
    mockInstallHeadlessOnRemote.mockResolvedValue({
      platform: { platform: 'linux', arch: 'x64' },
      version: '1.3.0',
      remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
      remoteDataDir: '~/.notecove/headless/data',
      profile: 'default',
    });

    await installHeadlessCommand.parseAsync(
      ['--ssh', 'user@host', '--binary', '/tmp/my-release.tar.gz'],
      { from: 'user' }
    );

    expect(mockInstallHeadlessOnRemote).toHaveBeenCalledWith(
      expect.objectContaining({ binaryPath: '/tmp/my-release.tar.gz' })
    );
  });

  it('exits non-zero and prints the error when installHeadlessOnRemote rejects', async () => {
    mockInstallHeadlessOnRemote.mockRejectedValue(new Error('boom'));

    await installHeadlessCommand.parseAsync(['--ssh', 'user@host'], { from: 'user' });

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy.mock.calls.flat().join('\n')).toContain('boom');
  });

  it('passes repoRoot: null (instead of failing) when run outside any monorepo checkout, so an installed CLI can still resolve a release via download', async () => {
    const outsideDir = mkdtempSync(join(tmpdir(), 'nc-no-repo-root-cmd-'));
    process.argv[1] = join(outsideDir, 'notecove');
    mockInstallHeadlessOnRemote.mockResolvedValue({
      platform: { platform: 'linux', arch: 'x64' },
      version: '1.4.0',
      remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
      remoteDataDir: '~/.notecove/headless/data',
      profile: 'default',
    });

    try {
      await installHeadlessCommand.parseAsync(['--ssh', 'user@host'], { from: 'user' });

      expect(mockInstallHeadlessOnRemote).toHaveBeenCalledWith(
        expect.objectContaining({ repoRoot: null })
      );
      expect(exitSpy).not.toHaveBeenCalled();
    } finally {
      rmSync(outsideDir, { recursive: true, force: true });
    }
  });
});
