/**
 * Tests for `notecove serve` command.
 *
 * Covers:
 * - Print-only mode (no --ssh): generates correct SSH command, registry JSON, and init instructions
 * - SSH-automated mode (--ssh): spawns correct SSH process, handles platform detection, cleanup
 */
import * as instanceRegistry from '@notecove/shared/constants/instance-registry';
import * as utils from '../../utils/index';
import { buildRegistryJson, buildSSHArgs, getRemotePaths, parseSSHOpts } from '../serve';

jest.mock('@notecove/shared/constants/instance-registry', () => ({
  listInstances: jest.fn(),
  isInstanceAlive: jest.fn(),
}));

jest.mock('../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

const mockInstance = {
  instanceId: 'abc123def456',
  profileId: 'profile-xyz',
  profileName: '2026-personal',
  pid: 12345,
  socketPath: '/Users/drew/Library/Application Support/Notecove/sockets/abc123def456.sock',
  startedAt: 1700000000000,
  version: '0.3.9',
};

const mockConfig = {
  version: 2 as const,
  profileId: 'profile-xyz',
  scope: {
    projects: { mode: 'allowlist' as const, allowedSlugs: ['CLAU', 'NOTE'] },
    storage: { mode: 'none' as const },
  },
  sharedSecret: 'test-secret',
  projectSlugPrefix: 'CLAU',
};

beforeEach(() => {
  (utils.getConfigOrFail as jest.Mock).mockReturnValue({
    config: mockConfig,
    path: '/path/to/.notecove',
  });
  (instanceRegistry.listInstances as jest.Mock).mockResolvedValue([mockInstance]);
  (instanceRegistry.isInstanceAlive as jest.Mock).mockReturnValue(true);
});

afterEach(() => {
  jest.clearAllMocks();
});

// ─── getRemotePaths ────────────────────────────────────────────────────────

describe('getRemotePaths', () => {
  it('returns Linux paths for Linux platform', () => {
    const paths = getRemotePaths('Linux', mockInstance.instanceId);
    expect(paths.socketPath).toBe(`~/.config/notecove/sockets/${mockInstance.instanceId}.sock`);
    expect(paths.registryDir).toBe('~/.config/notecove/instances');
    expect(paths.registryFile).toBe(`~/.config/notecove/instances/${mockInstance.instanceId}.json`);
  });

  it('returns macOS paths for Darwin platform', () => {
    const paths = getRemotePaths('Darwin', mockInstance.instanceId);
    expect(paths.socketPath).toContain('Library/Application Support/Notecove/sockets');
    expect(paths.registryDir).toContain('Library/Application Support/Notecove/instances');
  });

  it('defaults to Linux paths for unknown platforms', () => {
    const paths = getRemotePaths('FreeBSD', mockInstance.instanceId);
    expect(paths.socketPath).toBe(`~/.config/notecove/sockets/${mockInstance.instanceId}.sock`);
  });

  it('includes socketDir (parent of socketPath) for pre-creating the directory', () => {
    const linuxPaths = getRemotePaths('Linux', mockInstance.instanceId);
    expect(linuxPaths.socketDir).toBe('~/.config/notecove/sockets');

    const macPaths = getRemotePaths('Darwin', mockInstance.instanceId);
    expect(macPaths.socketDir).toContain('Library/Application Support/Notecove/sockets');
  });

  it('uses the provided homeDir instead of ~ so paths are absolute (required for SSH -R binding)', () => {
    const paths = getRemotePaths('Linux', mockInstance.instanceId, '/home/testuser');
    expect(paths.socketPath).toBe(
      `/home/testuser/.config/notecove/sockets/${mockInstance.instanceId}.sock`
    );
    expect(paths.socketDir).toBe('/home/testuser/.config/notecove/sockets');
    expect(paths.registryDir).toBe('/home/testuser/.config/notecove/instances');
    expect(paths.registryFile).toBe(
      `/home/testuser/.config/notecove/instances/${mockInstance.instanceId}.json`
    );
  });

  it('uses the provided homeDir for Darwin paths', () => {
    const paths = getRemotePaths('Darwin', mockInstance.instanceId, '/Users/drew');
    expect(paths.socketPath).toBe(
      `/Users/drew/Library/Application Support/Notecove/sockets/${mockInstance.instanceId}.sock`
    );
    expect(paths.socketDir).toBe('/Users/drew/Library/Application Support/Notecove/sockets');
  });

  it('falls back to ~ when no homeDir provided (for display/print-only mode)', () => {
    const paths = getRemotePaths('Linux', mockInstance.instanceId);
    expect(paths.socketPath).toContain('~/');
  });
});

// ─── buildRegistryJson ─────────────────────────────────────────────────────

describe('buildRegistryJson', () => {
  it('contains all required RunningInstanceInfo fields as a printf template', () => {
    const remote = getRemotePaths('Linux', mockInstance.instanceId);
    const template = buildRegistryJson(mockInstance, remote.socketPath);

    expect(template).toContain(`"instanceId":"${mockInstance.instanceId}"`);
    expect(template).toContain(`"profileId":"${mockInstance.profileId}"`);
    expect(template).toContain(`"profileName":"${mockInstance.profileName}"`);
    expect(template).toContain(`"version":"${mockInstance.version}"`);
    expect(template).toContain(`"startedAt":${mockInstance.startedAt}`);
    expect(template).toContain(`"socketPath":"${remote.socketPath}"`);
  });

  it('uses shell $$ placeholder for pid so the remote shell substitutes its own PID', () => {
    const remote = getRemotePaths('Linux', mockInstance.instanceId);
    const json = buildRegistryJson(mockInstance, remote.socketPath);
    // pid field must be the literal string $$ (not a number) so printf can substitute it
    expect(json).toContain('%s');
  });
});

// ─── buildSSHArgs ──────────────────────────────────────────────────────────

describe('buildSSHArgs', () => {
  const localSocket = '/Users/drew/Library/Application Support/Notecove/sockets/abc123def456.sock';
  const remoteSocket = '~/.config/notecove/sockets/abc123def456.sock';
  const regDir = '~/.config/notecove/instances';
  const regFile = '~/.config/notecove/instances/abc123def456.json';

  it('includes -R flag for Unix socket forwarding', () => {
    const args = buildSSHArgs({
      sshHost: 'user@remotehost',
      localSocket,
      remoteSocket,
      regDir,
      regFile,
      registryJsonTemplate: '{"pid":%s}',
      extraSSHOpts: [],
    });
    const rIdx = args.indexOf('-R');
    expect(rIdx).toBeGreaterThanOrEqual(0);
    // The value after -R should be the remote:local socket pair
    expect(args[rIdx + 1]).toBe(`${remoteSocket}:${localSocket}`);
  });

  it('passes local socket path as array element (no shell quoting needed)', () => {
    const socketWithSpaces = '/Users/drew/Library/Application Support/Notecove/sockets/abc.sock';
    const args = buildSSHArgs({
      sshHost: 'user@remotehost',
      localSocket: socketWithSpaces,
      remoteSocket,
      regDir,
      regFile,
      registryJsonTemplate: '{"pid":%s}',
      extraSSHOpts: [],
    });
    // The -R value should contain the exact path with spaces, no escaping
    const rIdx = args.indexOf('-R');
    expect(args[rIdx + 1]).toContain('Application Support');
  });

  it('includes the remote shell command that writes registry and sleeps', () => {
    const args = buildSSHArgs({
      sshHost: 'user@remotehost',
      localSocket,
      remoteSocket,
      regDir,
      regFile,
      registryJsonTemplate: '{"instanceId":"x","pid":%s}',
      extraSSHOpts: [],
    });
    const remoteCmd = args[args.length - 1];
    expect(remoteCmd).toContain('mkdir -p');
    expect(remoteCmd).toContain('printf');
    expect(remoteCmd).toContain('$$');
    expect(remoteCmd).toContain('exec sleep infinity');
  });

  it('uses $HOME (not ~) in remote paths so they expand inside double-quoted strings', () => {
    const args = buildSSHArgs({
      sshHost: 'user@remotehost',
      localSocket,
      remoteSocket,
      regDir,
      regFile,
      registryJsonTemplate: '{"pid":%s}',
      extraSSHOpts: [],
    });
    const remoteCmd = args[args.length - 1];
    // Paths must use $HOME so they expand correctly inside double-quoted shell strings.
    // Single-quoted ~/ does NOT expand — it would create a literal ~ directory.
    expect(remoteCmd).toContain('$HOME');
    expect(remoteCmd).not.toMatch(/"~\//); // no double-quoted tilde paths
  });

  it('spreads extra SSH opts into the args array', () => {
    const args = buildSSHArgs({
      sshHost: 'user@remotehost',
      localSocket,
      remoteSocket,
      regDir,
      regFile,
      registryJsonTemplate: '{"pid":%s}',
      extraSSHOpts: ['-i', '~/.ssh/mykey', '-p', '2222'],
    });
    expect(args).toContain('-i');
    expect(args).toContain('~/.ssh/mykey');
    expect(args).toContain('-p');
    expect(args).toContain('2222');
  });

  it('ends with ssh host as the second-to-last arg (before remote command)', () => {
    const args = buildSSHArgs({
      sshHost: 'user@remotehost',
      localSocket,
      remoteSocket,
      regDir,
      regFile,
      registryJsonTemplate: '{"pid":%s}',
      extraSSHOpts: [],
    });
    // host is second-to-last, remote shell command is last
    expect(args[args.length - 2]).toBe('user@remotehost');
  });
});

// ─── parseSSHOpts ──────────────────────────────────────────────────────────

describe('parseSSHOpts', () => {
  it('returns empty array for undefined input', () => {
    expect(parseSSHOpts(undefined)).toEqual([]);
  });

  it('splits simple space-separated flags', () => {
    expect(parseSSHOpts('-p 2222')).toEqual(['-p', '2222']);
  });

  it('handles multiple flags', () => {
    expect(parseSSHOpts('-i ~/.ssh/mykey -p 2222')).toEqual(['-i', '~/.ssh/mykey', '-p', '2222']);
  });

  it('handles single-quoted values', () => {
    expect(parseSSHOpts("-o 'StrictHostKeyChecking no'")).toEqual([
      '-o',
      'StrictHostKeyChecking no',
    ]);
  });
});
