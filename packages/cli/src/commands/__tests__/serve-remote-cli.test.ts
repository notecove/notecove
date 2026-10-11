/**
 * Tests for serve-remote-cli.ts
 *
 * Covers:
 * - findLocalBundlePath: locates dist-bundle/cli.cjs from the running process's __dirname
 * - compareVersions: semver comparison between local and remote CLI versions
 * - translateSshOptsForScp: translates SSH argv tokens to scp-compatible argv (notably -p → -P)
 * - findRemoteCli: detects notecove on a remote host via SSH (PATH and common locations)
 * - checkRemoteNodeVersion: verifies Node.js 18+ is installed on the remote
 * - installRemoteCli: copies CLI bundle to remote via scp + sets up symlink
 * - checkOrInstallRemoteCli: orchestrates detection, version comparison, and optional install
 */
import { spawn } from 'child_process';
import { existsSync } from 'fs';
import readline from 'readline';

jest.mock('child_process', () => ({
  spawn: jest.fn(),
}));

jest.mock('fs', () => ({
  existsSync: jest.fn(),
}));

// Mock chalk to avoid ESM/CJS interop issues with chalk v5.
// Use jest.fn() with mock-prefixed variable so jest hoisting works AND
// resetAllMocks can manage the implementations (re-applied in beforeEach).
const mockChalk = {
  green: jest.fn((s: string) => s),
  yellow: jest.fn((s: string) => s),
  blue: jest.fn((s: string) => s),
  cyan: jest.fn((s: string) => s),
  red: jest.fn((s: string) => s),
};
jest.mock('chalk', () => ({ __esModule: true, default: mockChalk }));

// Mock readline for interactive prompt tests
const mockQuestion = jest.fn();
const mockClose = jest.fn();
jest.mock('readline', () => ({
  createInterface: jest.fn(),
}));

import {
  findLocalBundlePath,
  compareVersions,
  translateSshOptsForScp,
  findRemoteCli,
  checkRemoteNodeVersion,
  installRemoteCli,
  checkOrInstallRemoteCli,
} from '../serve-remote-cli';
import { CLI_VERSION } from '../../version';
import * as nodePath from 'path';

/** Converts a POSIX-style literal to the host path format (a no-op on macOS/Linux). */
const nativePath = (p: string): string => nodePath.normalize(p);

// ─── Helpers ────────────────────────────────────────────────────────────────

// Re-applied each beforeEach after resetAllMocks clears the implementation
function setupReadlineMock() {
  (readline.createInterface as jest.Mock).mockImplementation(() => ({
    question: mockQuestion,
    close: mockClose,
  }));
}

/**
 * Creates a mock child_process spawn result.
 * Callbacks fire synchronously for predictable test execution.
 */
function createMockProc(stdout: string, exitCode: number) {
  return {
    stdout: {
      on: jest.fn().mockImplementation((event: string, cb: (data: Buffer) => void) => {
        if (event === 'data') cb(Buffer.from(stdout));
      }),
    },
    stderr: { on: jest.fn() },
    on: jest.fn().mockImplementation((event: string, cb: (code: number | null) => void) => {
      if (event === 'close') cb(exitCode);
    }),
  };
}

const mockSpawn = spawn as jest.Mock;

beforeEach(() => {
  // resetAllMocks clears mockReturnValueOnce queues — prevents cross-test contamination
  // when a test fails before consuming all its queued mocks.
  // NOTE: also resets jest.fn() implementations, so re-apply them below.
  jest.resetAllMocks();
  setupReadlineMock();
  // Re-apply chalk identity implementations (reset by resetAllMocks)
  mockChalk.green.mockImplementation((s: string) => s);
  mockChalk.yellow.mockImplementation((s: string) => s);
  mockChalk.blue.mockImplementation((s: string) => s);
  mockChalk.cyan.mockImplementation((s: string) => s);
  mockChalk.red.mockImplementation((s: string) => s);
  // Restore isTTY default (some tests modify it)
  Object.defineProperty(process.stdin, 'isTTY', {
    value: true,
    configurable: true,
  });
});

// ─── CLI_VERSION ─────────────────────────────────────────────────────────────

describe('CLI_VERSION', () => {
  it('is a semver string', () => {
    expect(CLI_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

// ─── findLocalBundlePath ─────────────────────────────────────────────────────

describe('findLocalBundlePath', () => {
  it('finds bundle in same directory (production mode: dist-bundle/)', () => {
    (existsSync as jest.Mock).mockImplementation(
      (p: string) => p === nodePath.resolve('/fake/dist-bundle/cli.cjs')
    );
    const result = findLocalBundlePath('/fake/dist-bundle');
    expect(result).toBe(nodePath.resolve('/fake/dist-bundle/cli.cjs'));
  });

  it('finds bundle two levels up from searchDir (dev mode: dist/commands/)', () => {
    (existsSync as jest.Mock).mockImplementation(
      (p: string) => p === nodePath.resolve('/fake/dist-bundle/cli.cjs')
    );
    const result = findLocalBundlePath('/fake/dist/commands');
    expect(result).toBe(nodePath.resolve('/fake/dist-bundle/cli.cjs'));
  });

  it('throws a descriptive error if bundle not found in any candidate', () => {
    (existsSync as jest.Mock).mockReturnValue(false);
    expect(() => findLocalBundlePath('/nonexistent')).toThrow('Cannot locate notecove CLI bundle');
  });
});

// ─── compareVersions ─────────────────────────────────────────────────────────

describe('compareVersions', () => {
  it('returns "older" when local is older than remote', () => {
    expect(compareVersions('0.3.0', '0.4.0')).toBe('older');
  });

  it('returns "newer" when local is newer than remote', () => {
    expect(compareVersions('0.4.0', '0.3.0')).toBe('newer');
  });

  it('returns "same" for identical versions', () => {
    expect(compareVersions('0.3.0', '0.3.0')).toBe('same');
  });

  it('handles v-prefixed versions', () => {
    expect(compareVersions('0.3.0', 'v0.4.0')).toBe('older');
    expect(compareVersions('v0.3.0', 'v0.3.0')).toBe('same');
  });

  it('compares major versions correctly', () => {
    expect(compareVersions('1.0.0', '2.0.0')).toBe('older');
    expect(compareVersions('2.0.0', '1.9.9')).toBe('newer');
  });

  it('compares patch versions correctly', () => {
    expect(compareVersions('0.3.1', '0.3.2')).toBe('older');
    expect(compareVersions('0.3.2', '0.3.1')).toBe('newer');
  });
});

// ─── translateSshOptsForScp ───────────────────────────────────────────────────

describe('translateSshOptsForScp', () => {
  it('converts -p PORT to -P PORT (scp uses capital P for port)', () => {
    expect(translateSshOptsForScp(['-p', '2222'])).toEqual(['-P', '2222']);
  });

  it('passes -i flag through unchanged', () => {
    expect(translateSshOptsForScp(['-i', '~/.ssh/mykey'])).toEqual(['-i', '~/.ssh/mykey']);
  });

  it('returns empty array for empty input', () => {
    expect(translateSshOptsForScp([])).toEqual([]);
  });

  it('handles mixed flags with port translation', () => {
    const result = translateSshOptsForScp(['-i', '~/.ssh/mykey', '-p', '2222']);
    expect(result).toEqual(['-i', '~/.ssh/mykey', '-P', '2222']);
  });

  it('passes -o option through unchanged', () => {
    expect(translateSshOptsForScp(['-o', 'StrictHostKeyChecking no'])).toEqual([
      '-o',
      'StrictHostKeyChecking no',
    ]);
  });
});

// ─── findRemoteCli ───────────────────────────────────────────────────────────

describe('findRemoteCli', () => {
  it('returns inPath: true when notecove is found via which', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/local/bin/notecove\n', 0));
    const result = await findRemoteCli('user@host', []);
    expect(result).toEqual({ path: '/usr/local/bin/notecove', inPath: true });
  });

  it('returns inPath: false with path when found in common location but not in PATH', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('/home/user/.local/bin/notecove\n', 0));
    const result = await findRemoteCli('user@host', []);
    expect(result).toEqual({
      path: '/home/user/.local/bin/notecove',
      inPath: false,
    });
  });

  it('returns null when notecove is not found anywhere', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    const result = await findRemoteCli('user@host', []);
    expect(result).toBeNull();
  });

  it('includes extraSSHOpts in the SSH command', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/bin/notecove\n', 0));
    await findRemoteCli('user@host', ['-p', '2222', '-i', '~/.ssh/key']);
    expect(mockSpawn).toHaveBeenCalledWith(
      'ssh',
      expect.arrayContaining(['-p', '2222', '-i', '~/.ssh/key']),
      expect.anything()
    );
  });

  it('trims whitespace from the found path', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('  /usr/local/bin/notecove  \n', 0));
    const result = await findRemoteCli('user@host', []);
    expect(result?.path).toBe('/usr/local/bin/notecove');
  });

  it('uses bash -l -c for the which command so login-shell PATH is searched', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/local/bin/notecove\n', 0));
    await findRemoteCli('user@host', []);
    const args: string[] = mockSpawn.mock.calls[0][1];
    const remoteCmd = args[args.length - 1];
    expect(remoteCmd).toMatch(/bash\s+-l\s+-c/);
  });

  it('uses bash -l -c for the probe command so login-shell PATH is searched', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0)); // which: not found
    mockSpawn.mockReturnValueOnce(createMockProc('/home/user/.local/bin/notecove\n', 0));
    await findRemoteCli('user@host', []);
    const probeArgs: string[] = mockSpawn.mock.calls[1][1];
    const probeCmd = probeArgs[probeArgs.length - 1];
    expect(probeCmd).toMatch(/bash\s+-l\s+-c/);
  });

  it('returns inPath: true when notecove found via login-shell which (not just PATH)', async () => {
    // Simulates: which fails without bash -l, but succeeds with it (NVM-installed notecove)
    mockSpawn.mockReturnValueOnce(
      createMockProc('/home/user/.nvm/versions/node/v20.0.0/bin/notecove\n', 0)
    );
    const result = await findRemoteCli('user@host', []);
    expect(result).toEqual({
      path: '/home/user/.nvm/versions/node/v20.0.0/bin/notecove',
      inPath: true,
    });
  });

  it('ignores profile script stdout noise and parses last non-empty line', async () => {
    // Some profiles echo messages to stdout (e.g. "Now using node v20")
    mockSpawn.mockReturnValueOnce(
      createMockProc('Now using node v20.0.0\n/usr/local/bin/notecove\n', 0)
    );
    const result = await findRemoteCli('user@host', []);
    expect(result?.path).toBe('/usr/local/bin/notecove');
  });
});

// ─── checkRemoteNodeVersion ──────────────────────────────────────────────────

describe('checkRemoteNodeVersion', () => {
  it('returns version string when node >= 18', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('v20.11.0\n', 0));
    const version = await checkRemoteNodeVersion('user@host', []);
    expect(version).toBe('v20.11.0');
  });

  it('throws a clear error when node version is below 18', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('v16.20.0\n', 0));
    await expect(checkRemoteNodeVersion('user@host', [])).rejects.toThrow(/Node\.js 18\+/);
  });

  it('throws when node is not installed (MISSING output)', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0));
    await expect(checkRemoteNodeVersion('user@host', [])).rejects.toThrow(
      /Node\.js is not installed/
    );
  });

  it('throws when node command fails (non-zero exit)', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('', 127));
    await expect(checkRemoteNodeVersion('user@host', [])).rejects.toThrow();
  });

  it('includes extraSSHOpts in the SSH command', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('v22.0.0\n', 0));
    await checkRemoteNodeVersion('user@host', ['-i', '~/.ssh/key']);
    expect(mockSpawn).toHaveBeenCalledWith(
      'ssh',
      expect.arrayContaining(['-i', '~/.ssh/key']),
      expect.anything()
    );
  });

  it('uses bash -l -c so login-shell PATH (NVM etc.) is available', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('v20.0.0\n', 0));
    await checkRemoteNodeVersion('user@host', []);
    const args: string[] = mockSpawn.mock.calls[0][1];
    const remoteCmd = args[args.length - 1];
    expect(remoteCmd).toMatch(/bash\s+-l\s+-c/);
  });
});

// ─── installRemoteCli ────────────────────────────────────────────────────────

describe('installRemoteCli', () => {
  it('creates remote lib directory via SSH before copying', async () => {
    // mkdir ssh call
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    // scp cli.cjs
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    // scp notecove wrapper
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    // ssh chmod + symlink
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    // ssh verify
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0));

    await installRemoteCli({
      sshHost: 'user@host',
      extraSSHOpts: [],
      localBundleDir: '/local/dist-bundle',
    });

    const firstCall = mockSpawn.mock.calls[0];
    expect(firstCall[0]).toBe('ssh');
    expect(firstCall[1]).toContain('user@host');
    const sshCmd = firstCall[1][firstCall[1].length - 1] as string;
    expect(sshCmd).toContain('mkdir -p');
    expect(sshCmd).toContain('.local/lib/notecove');
  });

  it('copies cli.cjs and notecove wrapper via scp', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // mkdir
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // scp cli.cjs
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // scp notecove
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // chmod + symlink
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0)); // verify

    await installRemoteCli({
      sshHost: 'user@host',
      extraSSHOpts: [],
      localBundleDir: '/local/dist-bundle',
    });

    const scpCalls = mockSpawn.mock.calls.filter((c: unknown[]) => c[0] === 'scp');
    expect(scpCalls).toHaveLength(2);
    // cli.cjs copy
    expect(scpCalls[0][1]).toContain(nativePath('/local/dist-bundle/cli.cjs'));
    // notecove wrapper copy
    expect(scpCalls[1][1]).toContain(nativePath('/local/dist-bundle/notecove'));
  });

  it('sets executable bit and creates symlink at ~/.local/bin/notecove', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // mkdir
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // scp cli.cjs
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // scp notecove
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // chmod + symlink
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0)); // verify

    await installRemoteCli({
      sshHost: 'user@host',
      extraSSHOpts: [],
      localBundleDir: '/local/dist-bundle',
    });

    const chmodCall = mockSpawn.mock.calls[3]; // 4th call: chmod + symlink
    expect(chmodCall[0]).toBe('ssh');
    const cmd = chmodCall[1][chmodCall[1].length - 1] as string;
    expect(cmd).toContain('chmod +x');
    expect(cmd).toContain('ln -sf');
    expect(cmd).toContain('.local/bin/notecove');
  });

  it('translates -p to -P for scp when extra SSH opts include a port', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // mkdir
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // scp cli.cjs
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // scp notecove
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // chmod + symlink
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0)); // verify

    await installRemoteCli({
      sshHost: 'user@host',
      extraSSHOpts: ['-p', '2222'],
      localBundleDir: '/local/dist-bundle',
    });

    const scpCalls = mockSpawn.mock.calls.filter((c: unknown[]) => c[0] === 'scp');
    expect(scpCalls[0][1]).toContain('-P');
    expect(scpCalls[0][1]).toContain('2222');
    expect(scpCalls[0][1]).not.toContain('-p');
  });

  it('throws if the verify step fails', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // mkdir
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // scp cli.cjs
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // scp notecove
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // chmod + symlink
    mockSpawn.mockReturnValueOnce(createMockProc('', 1)); // verify FAILS

    await expect(
      installRemoteCli({
        sshHost: 'user@host',
        extraSSHOpts: [],
        localBundleDir: '/local/dist-bundle',
      })
    ).rejects.toThrow(/install.*failed/i);
  });
});

// ─── checkOrInstallRemoteCli ──────────────────────────────────────────────────

describe('checkOrInstallRemoteCli', () => {
  const baseOpts = {
    sshHost: 'user@host',
    extraSSHOpts: [] as string[],
    installCli: false,
    localVersion: '0.3.0',
    localBundleDir: '/local/dist-bundle',
  };

  it('logs success when remote version matches local', async () => {
    // findRemoteCli: found in PATH
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/bin/notecove\n', 0));
    // version check: same
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0));

    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    await checkOrInstallRemoteCli(baseOpts);
    expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('up to date'));
    consoleSpy.mockRestore();
  });

  it('warns when remote version is older than local', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/bin/notecove\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('0.2.0\n', 0));

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await checkOrInstallRemoteCli(baseOpts);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('--install-cli'));
    warnSpy.mockRestore();
  });

  it('upgrades automatically when remote is older and --install-cli is set', async () => {
    // findRemoteCli
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/bin/notecove\n', 0));
    // version: older
    mockSpawn.mockReturnValueOnce(createMockProc('0.2.0\n', 0));
    // installRemoteCli calls: mkdir, scp×2, chmod+symlink, verify
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0));

    await checkOrInstallRemoteCli({ ...baseOpts, installCli: true });
    // Should have called spawn for install (>3 calls total)
    expect(mockSpawn).toHaveBeenCalledTimes(7);
  });

  it('warns when remote version is newer than local', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/bin/notecove\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('0.9.0\n', 0));

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await checkOrInstallRemoteCli(baseOpts);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('newer'));
    warnSpy.mockRestore();
  });

  it('reports path advisory when notecove found but not in PATH', async () => {
    // which: MISSING
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0));
    // probe: found
    mockSpawn.mockReturnValueOnce(createMockProc('/home/user/.local/bin/notecove\n', 0));
    // version: same
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0));

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await checkOrInstallRemoteCli(baseOpts);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('not on PATH'));
    warnSpy.mockRestore();
  });

  it('prompts interactively when notecove not found and no --install-cli (TTY)', async () => {
    // findRemoteCli: not found
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    // User answers 'n'
    mockQuestion.mockImplementation((_: string, cb: (ans: string) => void) => cb('n'));

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await checkOrInstallRemoteCli(baseOpts);
    expect(mockQuestion).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('installs when user answers y to interactive prompt', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0)); // which
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // probe
    mockQuestion.mockImplementation((_: string, cb: (ans: string) => void) => cb('y'));
    // Node.js check
    mockSpawn.mockReturnValueOnce(createMockProc('v20.0.0\n', 0));
    // installRemoteCli: mkdir, scp×2, chmod+symlink, verify
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0));

    await checkOrInstallRemoteCli(baseOpts);
    expect(mockSpawn).toHaveBeenCalledTimes(8);
  });

  it('warns and continues (no hang) when stdin is not a TTY and --install-cli not set', async () => {
    Object.defineProperty(process.stdin, 'isTTY', {
      value: false,
      configurable: true,
    });
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0)); // which
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // probe

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(checkOrInstallRemoteCli(baseOpts)).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('--install-cli'));
    expect(mockQuestion).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('skips node check and proceeds to install when force is true', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0)); // which
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // probe: not found
    // No node check spawn — force skips it
    // installRemoteCli: mkdir, scp×2, chmod+symlink, verify
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0));

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await checkOrInstallRemoteCli({ ...baseOpts, installCli: true, force: true });
    // 2 (find) + 5 (install) = 7, no node check call
    expect(mockSpawn).toHaveBeenCalledTimes(7);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('--force'));
    warnSpy.mockRestore();
  });

  it('installs automatically without prompt when --install-cli is set and not found', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0)); // which
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // probe
    mockSpawn.mockReturnValueOnce(createMockProc('v20.0.0\n', 0)); // node check
    // installRemoteCli: mkdir, scp×2, chmod+symlink, verify
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0));

    await checkOrInstallRemoteCli({ ...baseOpts, installCli: true });
    expect(mockQuestion).not.toHaveBeenCalled();
    expect(mockSpawn).toHaveBeenCalledTimes(8);
  });
});
