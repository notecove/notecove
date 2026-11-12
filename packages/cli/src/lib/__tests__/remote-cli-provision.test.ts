/**
 * Tests for remote-cli-provision.ts.
 *
 * `findRemoteCli`, `checkRemoteNodeVersion`, `installRemoteCli`, and
 * `translateSshOptsForScp` originated in `packages/cli/src/commands/serve-remote-cli.ts`
 * and were extracted here with no behavior change; their full coverage moved here with
 * them (that file now only has `findLocalBundlePath`, tested in its own
 * `serve-remote-cli.test.ts`).
 *
 * Everything else here (install cache, Node bootstrap, `ensureRemoteCliReady`) is new
 * behavior for Phase J (`notecove install-cli`).
 */
import { spawn } from 'child_process';
import * as nodePath from 'path';

jest.mock('child_process', () => ({
  spawn: jest.fn(),
}));

const mockQuestion = jest.fn();
const mockClose = jest.fn();
jest.mock('readline', () => ({
  createInterface: jest.fn(),
}));
import readline from 'readline';

const mockResolveTarballPath = jest.fn();
jest.mock('../../headless-install/resolve-release-tarball.js', () => ({
  resolveTarballPath: mockResolveTarballPath,
}));

import { CLI_VERSION } from '../../version';
import {
  findRemoteCli,
  checkRemoteNodeVersion,
  installRemoteCli,
  translateSshOptsForScp,
  findRemoteNodePath,
  readRemoteInstallCache,
  writeRemoteInstallCache,
  ensureRemoteCliReady,
  bootstrapRemoteNode,
  ensureRemoteNodeAvailable,
  installCliOnRemote,
} from '../remote-cli-provision';

/** Converts a POSIX-style literal to the host path format (a no-op on macOS/Linux). */
const nativePath = (p: string): string => nodePath.normalize(p);

function setupReadlineMock(): void {
  (readline.createInterface as jest.Mock).mockImplementation(() => ({
    question: mockQuestion,
    close: mockClose,
  }));
}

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
  jest.resetAllMocks();
  setupReadlineMock();
  Object.defineProperty(process.stdin, 'isTTY', {
    value: true,
    configurable: true,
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
//
// Ships the prebuilt SEA `notecove` binary (resolved via resolve-release-tarball.ts's
// `resolveTarballPath`, mocked here) instead of the old cli.cjs+Node-wrapper bundle —
// there is no remote Node.js dependency anymore.

describe('installRemoteCli', () => {
  beforeEach(() => {
    mockResolveTarballPath.mockResolvedValue('/local/tmp/notecove-release.tar.gz');
  });

  function mockHappyPath(verifyOutput = `${CLI_VERSION}\n`): void {
    mockSpawn.mockReturnValueOnce(createMockProc('Linux\n', 0)); // uname -s
    mockSpawn.mockReturnValueOnce(createMockProc('x86_64\n', 0)); // uname -m
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // mkdir -p releases/versions dirs
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // scp tarball
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // tar -xzf
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // chmod + symlinks
    mockSpawn.mockReturnValueOnce(createMockProc(verifyOutput, 0)); // verify --version
  }

  it('probes the remote platform via uname and resolves the release tarball for it', async () => {
    mockHappyPath();

    await installRemoteCli({ sshHost: 'user@host', extraSSHOpts: [], repoRoot: '/repo' });

    expect(mockResolveTarballPath).toHaveBeenCalledWith({
      binaryPath: undefined,
      repoRoot: '/repo',
      version: CLI_VERSION,
      target: { platform: 'linux', arch: 'x64' },
    });
  });

  it('creates the remote releases/versions directories via SSH before copying', async () => {
    mockHappyPath();

    await installRemoteCli({ sshHost: 'user@host', extraSSHOpts: [], repoRoot: '/repo' });

    const mkdirCall = mockSpawn.mock.calls[2];
    expect(mkdirCall[0]).toBe('ssh');
    expect(mkdirCall[1]).toContain('user@host');
    const sshCmd = mkdirCall[1][mkdirCall[1].length - 1] as string;
    expect(sshCmd).toContain('mkdir -p');
    expect(sshCmd).toContain('.notecove/cli/releases');
    expect(sshCmd).toContain(`.notecove/cli/versions/${CLI_VERSION}`);
  });

  it('ships the resolved tarball via scp into the releases dir', async () => {
    mockHappyPath();

    await installRemoteCli({ sshHost: 'user@host', extraSSHOpts: [], repoRoot: '/repo' });

    const scpCalls = mockSpawn.mock.calls.filter((c: unknown[]) => c[0] === 'scp');
    expect(scpCalls).toHaveLength(1);
    expect(scpCalls[0][1]).toContain(nativePath('/local/tmp/notecove-release.tar.gz'));
    expect((scpCalls[0][1] as string[]).join(' ')).toContain('.notecove/cli/releases');
  });

  it('extracts into the per-version directory and tars with -C', async () => {
    mockHappyPath();

    await installRemoteCli({ sshHost: 'user@host', extraSSHOpts: [], repoRoot: '/repo' });

    const tarCall = mockSpawn.mock.calls[4];
    expect(tarCall[0]).toBe('ssh');
    const cmd = tarCall[1][tarCall[1].length - 1] as string;
    expect(cmd).toContain('tar -xzf');
    expect(cmd).toContain(`.notecove/cli/versions/${CLI_VERSION}`);
  });

  it('sets executable bit and symlinks current + ~/.local/bin/notecove', async () => {
    mockHappyPath();

    await installRemoteCli({ sshHost: 'user@host', extraSSHOpts: [], repoRoot: '/repo' });

    const symlinkCall = mockSpawn.mock.calls[5];
    expect(symlinkCall[0]).toBe('ssh');
    const cmd = symlinkCall[1][symlinkCall[1].length - 1] as string;
    expect(cmd).toContain('chmod +x');
    expect(cmd).toContain('ln -sfn');
    expect(cmd).toContain('.notecove/cli/current');
    expect(cmd).toContain('ln -sf');
    expect(cmd).toContain('.local/bin/notecove');
  });

  it('translates -p to -P for scp when extra SSH opts include a port', async () => {
    mockHappyPath();

    await installRemoteCli({
      sshHost: 'user@host',
      extraSSHOpts: ['-p', '2222'],
      repoRoot: '/repo',
    });

    const scpCalls = mockSpawn.mock.calls.filter((c: unknown[]) => c[0] === 'scp');
    expect(scpCalls[0][1]).toContain('-P');
    expect(scpCalls[0][1]).toContain('2222');
    expect(scpCalls[0][1]).not.toContain('-p');
  });

  it('throws if the verify step fails', async () => {
    mockHappyPath();
    // Override the verify call (last of the 7 happy-path mocks) to fail instead.
    mockSpawn.mockReset();
    mockSpawn.mockReturnValueOnce(createMockProc('Linux\n', 0)); // uname -s
    mockSpawn.mockReturnValueOnce(createMockProc('x86_64\n', 0)); // uname -m
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // mkdir
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // scp tarball
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // tar -xzf
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // chmod + symlinks
    mockSpawn.mockReturnValueOnce(createMockProc('', 1)); // verify FAILS

    await expect(
      installRemoteCli({ sshHost: 'user@host', extraSSHOpts: [], repoRoot: '/repo' })
    ).rejects.toThrow(/install.*failed/i);
  });

  it('passes repoRoot through to resolveTarballPath, including null for no checkout', async () => {
    mockHappyPath();

    await installRemoteCli({ sshHost: 'user@host', extraSSHOpts: [], repoRoot: null });

    expect(mockResolveTarballPath).toHaveBeenCalledWith(
      expect.objectContaining({ repoRoot: null })
    );
  });
});

// ─── findRemoteNodePath (new) ──────────────────────────────────────────────────

describe('findRemoteNodePath', () => {
  it('returns the absolute path when node is found via login-shell which', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/local/bin/node\n', 0));
    const result = await findRemoteNodePath('user@host', []);
    expect(result).toBe('/usr/local/bin/node');
  });

  it('returns null when node is not found', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0));
    const result = await findRemoteNodePath('user@host', []);
    expect(result).toBeNull();
  });

  it('uses bash -l -c so login-shell PATH (NVM etc.) is searched', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/local/bin/node\n', 0));
    await findRemoteNodePath('user@host', []);
    const args: string[] = mockSpawn.mock.calls[0][1];
    expect(args[args.length - 1]).toMatch(/bash\s+-l\s+-c/);
  });
});

// ─── Install cache read/write (new) ────────────────────────────────────────────

describe('readRemoteInstallCache', () => {
  it('returns null when no cache file exists on the remote', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0));
    const result = await readRemoteInstallCache('user@host', []);
    expect(result).toBeNull();
  });

  it('parses a valid cache file', async () => {
    mockSpawn.mockReturnValueOnce(
      createMockProc('{"nodePath":"/usr/bin/node","cliPath":"/home/user/.local/bin/notecove"}\n', 0)
    );
    const result = await readRemoteInstallCache('user@host', []);
    expect(result).toEqual({
      nodePath: '/usr/bin/node',
      cliPath: '/home/user/.local/bin/notecove',
    });
  });

  it('returns null (cache miss) rather than throwing on corrupt cache content', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('not valid json\n', 0));
    const result = await readRemoteInstallCache('user@host', []);
    expect(result).toBeNull();
  });
});

describe('writeRemoteInstallCache', () => {
  it('writes the cache as JSON to the remote marker file', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    await writeRemoteInstallCache('user@host', [], {
      nodePath: '/usr/bin/node',
      cliPath: '/home/user/.local/bin/notecove',
    });

    const call = mockSpawn.mock.calls[0];
    const remoteCmd = call[1][call[1].length - 1] as string;
    expect(remoteCmd).toContain('.notecove/remote-install.json');
    expect(remoteCmd).toContain('/usr/bin/node');
    expect(remoteCmd).toContain('/home/user/.local/bin/notecove');
  });

  it('escapes an embedded single quote in a resolved path instead of breaking out of the shell literal', async () => {
    // cliPath/nodePath come from `which`/`find` output on the remote, which can
    // legitimately contain an apostrophe (e.g. a home directory like `/home/o'brien`).
    // The previous `printf '%s' '${json}'` embedding broke the shell literal open at
    // that quote instead of writing it as data.
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    await writeRemoteInstallCache('user@host', [], {
      nodePath: '/usr/bin/node',
      cliPath: "/home/o'brien/.local/bin/notecove",
    });

    const call = mockSpawn.mock.calls[0];
    const remoteCmd = call[1][call[1].length - 1] as string;
    // The single quote must be escaped (closed, escaped literal, reopened), never left
    // to terminate the surrounding '...' string unescaped.
    expect(remoteCmd).not.toMatch(/(?<!\\)'o'brien/);
    expect(remoteCmd).toContain("o'\\''brien");
  });
});

// ─── bootstrapRemoteNode (new) ─────────────────────────────────────────────────

describe('bootstrapRemoteNode', () => {
  it('downloads and installs a private Node runtime, returning its absolute path', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('Linux\n', 0)); // uname -s
    mockSpawn.mockReturnValueOnce(createMockProc('x86_64\n', 0)); // uname -m
    mockSpawn.mockReturnValueOnce(createMockProc('/home/user\n', 0)); // echo $HOME
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // mkdir + curl | tar
    mockSpawn.mockReturnValueOnce(createMockProc('v20.18.1\n', 0)); // verify

    const result = await bootstrapRemoteNode('user@host', []);
    expect(result).toBe('/home/user/.notecove/node-runtime/bin/node');

    const downloadCall = mockSpawn.mock.calls[3];
    const downloadCmd = downloadCall[1][downloadCall[1].length - 1] as string;
    expect(downloadCmd).toContain('nodejs.org/dist');
    expect(downloadCmd).toContain('linux-x64');
  });

  it('maps darwin/arm64 to the correct download target', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('Darwin\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('arm64\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('/Users/user\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('v20.18.1\n', 0));

    await bootstrapRemoteNode('user@host', []);

    const downloadCall = mockSpawn.mock.calls[3];
    const downloadCmd = downloadCall[1][downloadCall[1].length - 1] as string;
    expect(downloadCmd).toContain('darwin-arm64');
  });

  it('throws on an unsupported remote platform', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('SunOS\n', 0)); // uname -s
    mockSpawn.mockReturnValueOnce(createMockProc('x86_64\n', 0)); // uname -m
    await expect(bootstrapRemoteNode('user@host', [])).rejects.toThrow(
      /Unsupported remote platform/
    );
  });

  it('throws a descriptive error if verification fails after install', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('Linux\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('x86_64\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('/home/user\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 1)); // verify fails

    await expect(bootstrapRemoteNode('user@host', [])).rejects.toThrow(/bootstrap failed/i);
  });
});

// ─── ensureRemoteNodeAvailable (new) ───────────────────────────────────────────

describe('ensureRemoteNodeAvailable', () => {
  it('returns the existing path without prompting when node is already present', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/bin/node\n', 0));
    const result = await ensureRemoteNodeAvailable('user@host', []);
    expect(result).toBe('/usr/bin/node');
    expect(mockQuestion).not.toHaveBeenCalled();
  });

  it('bootstraps automatically when autoAcceptBootstrap is set and node is missing', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0)); // findRemoteNodePath
    mockSpawn.mockReturnValueOnce(createMockProc('Linux\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('x86_64\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('/home/user\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('v20.18.1\n', 0));

    const result = await ensureRemoteNodeAvailable('user@host', [], { autoAcceptBootstrap: true });
    expect(result).toBe('/home/user/.notecove/node-runtime/bin/node');
    expect(mockQuestion).not.toHaveBeenCalled();
  });

  it('prompts interactively and bootstraps on "y" when node is missing (TTY)', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0));
    mockQuestion.mockImplementation((_: string, cb: (ans: string) => void) => cb('y'));
    mockSpawn.mockReturnValueOnce(createMockProc('Linux\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('x86_64\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('/home/user\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('v20.18.1\n', 0));

    const result = await ensureRemoteNodeAvailable('user@host', []);
    expect(result).toBe('/home/user/.notecove/node-runtime/bin/node');
  });

  it('throws when the user declines the interactive prompt', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0));
    mockQuestion.mockImplementation((_: string, cb: (ans: string) => void) => cb('n'));

    await expect(ensureRemoteNodeAvailable('user@host', [])).rejects.toThrow(
      /Node\.js is required/
    );
  });

  it('throws without prompting when stdin is not a TTY and autoAcceptBootstrap is not set', async () => {
    Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0));

    await expect(ensureRemoteNodeAvailable('user@host', [])).rejects.toThrow(/not a TTY/);
    expect(mockQuestion).not.toHaveBeenCalled();
  });
});

// ─── ensureRemoteCliReady (new — fail-fast check used by notecove link --ssh) ──

describe('ensureRemoteCliReady', () => {
  it('returns the cached entry directly when the cached paths still exec successfully', async () => {
    mockSpawn.mockReturnValueOnce(
      createMockProc('{"nodePath":"/usr/bin/node","cliPath":"/home/user/.local/bin/notecove"}\n', 0)
    );
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0)); // cached cliPath exec succeeds
    mockSpawn.mockReturnValueOnce(createMockProc('v22.0.0\n', 0)); // cached nodePath exec succeeds

    const result = await ensureRemoteCliReady('user@host', []);
    expect(result).toEqual({
      nodePath: '/usr/bin/node',
      cliPath: '/home/user/.local/bin/notecove',
    });
    expect(mockSpawn).toHaveBeenCalledTimes(3);
  });

  it('skips the login-shell wrapper for the fast cached-path execs', async () => {
    mockSpawn.mockReturnValueOnce(
      createMockProc('{"nodePath":"/usr/bin/node","cliPath":"/home/user/.local/bin/notecove"}\n', 0)
    );
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('v22.0.0\n', 0));

    await ensureRemoteCliReady('user@host', []);

    for (const execCall of [mockSpawn.mock.calls[1], mockSpawn.mock.calls[2]]) {
      const remoteCmd = execCall[1][execCall[1].length - 1] as string;
      expect(remoteCmd).not.toMatch(/bash\s+-l\s+-c/);
    }
  });

  it('falls back to a fresh probe when the cached cliPath execs fine but the cached nodePath does not', async () => {
    // Now that `nodePath` is actually used to invoke `sync-agent` on the remote (not just
    // informational), a stale cached `nodePath` alongside a still-working `cliPath` (e.g.
    // the shebang/PATH-resolved exec used only by this validation step) must not be
    // returned as "ready" — it would make the real sync-agent spawn fail later.
    mockSpawn.mockReturnValueOnce(
      createMockProc('{"nodePath":"/stale/node","cliPath":"/home/user/.local/bin/notecove"}\n', 0)
    );
    mockSpawn.mockReturnValueOnce(createMockProc('0.3.0\n', 0)); // cached cliPath exec succeeds
    mockSpawn.mockReturnValueOnce(createMockProc('', 127)); // cached nodePath exec fails
    mockSpawn.mockReturnValueOnce(
      createMockProc('/home/user/.nvm/versions/node/v22/bin/notecove\n', 0)
    ); // findRemoteCli: which
    mockSpawn.mockReturnValueOnce(
      createMockProc('/home/user/.nvm/versions/node/v22/bin/node\n', 0)
    ); // findRemoteNodePath
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // cache refresh write

    const result = await ensureRemoteCliReady('user@host', []);
    expect(result).toEqual({
      nodePath: '/home/user/.nvm/versions/node/v22/bin/node',
      cliPath: '/home/user/.nvm/versions/node/v22/bin/notecove',
    });
  });

  it('falls back to a fresh probe and refreshes the cache when the cached path is stale', async () => {
    mockSpawn.mockReturnValueOnce(
      createMockProc('{"nodePath":"/usr/bin/node","cliPath":"/home/user/.local/bin/notecove"}\n', 0)
    );
    mockSpawn.mockReturnValueOnce(createMockProc('', 127)); // cached exec: ENOENT-like failure
    mockSpawn.mockReturnValueOnce(
      createMockProc('/home/user/.nvm/versions/node/v22/bin/notecove\n', 0)
    ); // findRemoteCli: which
    mockSpawn.mockReturnValueOnce(
      createMockProc('/home/user/.nvm/versions/node/v22/bin/node\n', 0)
    ); // findRemoteNodePath
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // cache refresh write

    const result = await ensureRemoteCliReady('user@host', []);
    expect(result).toEqual({
      nodePath: '/home/user/.nvm/versions/node/v22/bin/node',
      cliPath: '/home/user/.nvm/versions/node/v22/bin/notecove',
    });
  });

  it('falls straight to the login-shell probe when there is no cache at all', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0)); // no cache file
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/local/bin/notecove\n', 0)); // findRemoteCli
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/local/bin/node\n', 0)); // findRemoteNodePath
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // cache write

    const result = await ensureRemoteCliReady('user@host', []);
    expect(result).toEqual({ nodePath: '/usr/local/bin/node', cliPath: '/usr/local/bin/notecove' });
  });

  it('throws an explicit "run install-cli first" error when both cache and probe fail', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0)); // no cache
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0)); // findRemoteCli: which fails
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // findRemoteCli: probe fails too (not found)
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0)); // findRemoteNodePath: also not found

    await expect(ensureRemoteCliReady('user@host', [])).rejects.toThrow(
      /notecove install-cli --ssh/
    );
  });
});

// ─── installCliOnRemote (new — notecove install-cli command's orchestrator) ───

describe('installCliOnRemote', () => {
  beforeEach(() => {
    mockResolveTarballPath.mockResolvedValue('/local/tmp/notecove-release.tar.gz');
  });

  it('uses the already-installed CLI and node, writing the cache without reinstalling', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/bin/node\n', 0)); // ensureRemoteNodeAvailable
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/local/bin/notecove\n', 0)); // findRemoteCli
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // cache write

    const result = await installCliOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot: '/repo',
    });

    expect(result).toEqual({ nodePath: '/usr/bin/node', cliPath: '/usr/local/bin/notecove' });
    const scpCalls = mockSpawn.mock.calls.filter((c: unknown[]) => c[0] === 'scp');
    expect(scpCalls).toHaveLength(0);
  });

  it('installs the CLI when not found, then writes the cache', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('/usr/bin/node\n', 0)); // ensureRemoteNodeAvailable
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0)); // findRemoteCli: not found (which)
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // findRemoteCli: probe, not found
    mockSpawn.mockReturnValueOnce(createMockProc('Linux\n', 0)); // installRemoteCli: uname -s
    mockSpawn.mockReturnValueOnce(createMockProc('x86_64\n', 0)); // installRemoteCli: uname -m
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // installRemoteCli: mkdir
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // installRemoteCli: scp tarball
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // installRemoteCli: tar -xzf
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // installRemoteCli: chmod + symlinks
    mockSpawn.mockReturnValueOnce(createMockProc(`${CLI_VERSION}\n`, 0)); // installRemoteCli: verify
    mockSpawn.mockReturnValueOnce(createMockProc('/home/user/.local/bin/notecove\n', 0)); // findRemoteCli again
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // cache write

    const result = await installCliOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot: '/repo',
    });

    expect(result).toEqual({
      nodePath: '/usr/bin/node',
      cliPath: '/home/user/.local/bin/notecove',
    });
  });

  it('bootstraps Node first when autoAcceptBootstrap is set and no node is present', async () => {
    mockSpawn.mockReturnValueOnce(createMockProc('MISSING\n', 0)); // findRemoteNodePath: not found
    mockSpawn.mockReturnValueOnce(createMockProc('Linux\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('x86_64\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('/home/user\n', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('', 0));
    mockSpawn.mockReturnValueOnce(createMockProc('v20.18.1\n', 0)); // bootstrap verify
    mockSpawn.mockReturnValueOnce(createMockProc('/home/user/.local/bin/notecove\n', 0)); // findRemoteCli
    mockSpawn.mockReturnValueOnce(createMockProc('', 0)); // cache write

    const result = await installCliOnRemote({
      sshHost: 'user@host',
      extraSSHOpts: [],
      repoRoot: '/repo',
      autoAcceptBootstrap: true,
    });

    expect(result.nodePath).toBe('/home/user/.notecove/node-runtime/bin/node');
  });
});
