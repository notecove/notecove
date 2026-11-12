/**
 * Tests for `notecove serve` command.
 *
 * Covers:
 * - Print-only mode (no --ssh): generates correct SSH command, registry JSON, and init instructions
 * - SSH-automated mode (--ssh): spawns correct SSH process, handles platform detection, cleanup
 */
import * as childProcess from 'child_process';
import * as instanceRegistry from '@notecove/shared/constants/instance-registry';
import * as utils from '../../utils/index';
import {
  buildRegistryJson,
  buildSSHArgs,
  checkAutosshAvailable,
  getRemotePaths,
  parseSSHOpts,
  getRemoteConfigPath,
  buildRemoteConfigJson,
  buildConfigWriteCommand,
  buildConfigCleanupCommand,
  buildControlMasterOpts,
  buildSetupScript,
  parseSetupOutput,
  maybeInstallRemoteCli,
  serveCommand,
} from '../serve';
import { installCliOnRemote } from '../../lib/remote-cli-provision';
import { findRepoRoot } from '../../lib/find-repo-root';

jest.mock('child_process', () => ({
  ...jest.requireActual<typeof childProcess>('child_process'),
  spawnSync: jest.fn(),
}));

jest.mock('../../lib/remote-cli-provision', () => ({
  installCliOnRemote: jest.fn(),
}));

jest.mock('../../lib/find-repo-root', () => ({
  findRepoRoot: jest.fn(),
}));

const mockInstallCliOnRemote = installCliOnRemote as jest.Mock;
const mockFindRepoRoot = findRepoRoot as jest.Mock;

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
    expect(remoteCmd).toContain('exec tail -f /dev/null');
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

  it('includes -o ServerAliveInterval=30 for keepalive detection', () => {
    const args = buildSSHArgs({
      sshHost: 'user@remotehost',
      localSocket,
      remoteSocket,
      regDir,
      regFile,
      registryJsonTemplate: '{"pid":%s}',
      extraSSHOpts: [],
    });
    expect(args).toContain('-o');
    expect(args).toContain('ServerAliveInterval=30');
  });

  it('includes -o ServerAliveCountMax=3 for keepalive detection', () => {
    const args = buildSSHArgs({
      sshHost: 'user@remotehost',
      localSocket,
      remoteSocket,
      regDir,
      regFile,
      registryJsonTemplate: '{"pid":%s}',
      extraSSHOpts: [],
    });
    expect(args).toContain('ServerAliveCountMax=3');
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

// ─── checkAutosshAvailable ────────────────────────────────────────────────

describe('checkAutosshAvailable', () => {
  const mockSpawnSync = childProcess.spawnSync as jest.Mock;

  beforeEach(() => {
    mockSpawnSync.mockClear();
  });

  it('returns true when autossh is on PATH (spawnSync exit status 0)', () => {
    mockSpawnSync.mockReturnValue({ status: 0 });
    expect(checkAutosshAvailable()).toBe(true);
  });

  it('returns false when autossh is not on PATH (spawnSync exit status 1)', () => {
    mockSpawnSync.mockReturnValue({ status: 1 });
    expect(checkAutosshAvailable()).toBe(false);
  });

  it('returns false when spawnSync errors (e.g., which not found)', () => {
    mockSpawnSync.mockReturnValue({ status: null, error: new Error('ENOENT') });
    expect(checkAutosshAvailable()).toBe(false);
  });

  it('calls spawnSync with which and autossh', () => {
    mockSpawnSync.mockReturnValue({ status: 0 });
    checkAutosshAvailable();
    expect(mockSpawnSync).toHaveBeenCalledWith(
      'which',
      ['autossh'],
      expect.objectContaining({ stdio: 'ignore' })
    );
  });
});

// ─── getRemoteConfigPath ──────────────────────────────────────────────────

describe('getRemoteConfigPath', () => {
  it('returns XDG config path with ~ when no homeDir provided', () => {
    expect(getRemoteConfigPath()).toBe('~/.config/notecove/.notecove');
  });

  it('returns absolute path when homeDir is provided', () => {
    expect(getRemoteConfigPath('/home/testuser')).toBe('/home/testuser/.config/notecove/.notecove');
  });

  it('returns absolute path for macOS homeDir', () => {
    expect(getRemoteConfigPath('/Users/drew')).toBe('/Users/drew/.config/notecove/.notecove');
  });
});

// ─── buildRemoteConfigJson ────────────────────────────────────────────────

type ParsedRemoteConfig = {
  version?: number;
  profileId?: string;
  sharedSecret?: string;
  scope?: {
    projects?: { mode: string; allowedSlugs?: string[] };
    storage?: { mode: string };
    sdAdmin?: boolean;
  };
  mcpSecret?: unknown;
  instanceId?: unknown;
  projectSlugPrefix?: unknown;
};

describe('buildRemoteConfigJson', () => {
  const fullConfig = {
    version: 2 as const,
    profileId: 'profile-xyz',
    scope: {
      projects: { mode: 'allowlist' as const, allowedSlugs: ['CLAU', 'NOTE'] },
      storage: { mode: 'sd-scoped' as const, allowedSdIds: ['sd1', 'sd2'] },
      sdAdmin: true,
    },
    sharedSecret: 'test-secret-123',
    instanceId: 'instance-abc',
    mcpSecret: 'mcp-secret-456',
    projectSlugPrefix: 'CLAU',
  };

  it('copies version, profileId, scope, and sharedSecret', () => {
    const json = buildRemoteConfigJson(fullConfig);
    const parsed = JSON.parse(json) as ParsedRemoteConfig;
    expect(parsed.version).toBe(2);
    expect(parsed.profileId).toBe('profile-xyz');
    expect(parsed.sharedSecret).toBe('test-secret-123');
    expect(parsed.scope).toEqual(fullConfig.scope);
  });

  it('excludes mcpSecret', () => {
    const json = buildRemoteConfigJson(fullConfig);
    const parsed = JSON.parse(json) as ParsedRemoteConfig;
    expect(parsed.mcpSecret).toBeUndefined();
  });

  it('excludes instanceId', () => {
    const json = buildRemoteConfigJson(fullConfig);
    const parsed = JSON.parse(json) as ParsedRemoteConfig;
    expect(parsed.instanceId).toBeUndefined();
  });

  it('excludes projectSlugPrefix (computed field)', () => {
    const json = buildRemoteConfigJson(fullConfig);
    const parsed = JSON.parse(json) as ParsedRemoteConfig;
    expect(parsed.projectSlugPrefix).toBeUndefined();
  });

  it('narrows projects from allowlist to a subset', () => {
    const json = buildRemoteConfigJson(fullConfig, { tasksProject: ['NOTE'] });
    const parsed = JSON.parse(json) as ParsedRemoteConfig;
    expect(parsed.scope!.projects).toEqual({ mode: 'allowlist', allowedSlugs: ['NOTE'] });
  });

  it('narrows projects from mode:all to specific slugs', () => {
    const allConfig = {
      ...fullConfig,
      scope: {
        ...fullConfig.scope,
        projects: { mode: 'all' as const, allowedSlugs: [] },
      },
    };
    const json = buildRemoteConfigJson(allConfig, { tasksProject: ['CLAU'] });
    const parsed = JSON.parse(json) as ParsedRemoteConfig;
    expect(parsed.scope!.projects).toEqual({ mode: 'allowlist', allowedSlugs: ['CLAU'] });
  });

  it('throws when narrowing to slugs not in the original allowlist', () => {
    expect(() => buildRemoteConfigJson(fullConfig, { tasksProject: ['NOPE'] })).toThrow(
      /not in the local scope/
    );
  });

  it('strips notes access with noNotes override', () => {
    const json = buildRemoteConfigJson(fullConfig, { noNotes: true });
    const parsed = JSON.parse(json) as ParsedRemoteConfig;
    expect(parsed.scope!.storage).toEqual({ mode: 'none' });
  });

  it('strips sdAdmin with noSdAdmin override', () => {
    const json = buildRemoteConfigJson(fullConfig, { noSdAdmin: true });
    const parsed = JSON.parse(json) as ParsedRemoteConfig;
    expect(parsed.scope!.sdAdmin).toBeUndefined();
  });

  it('applies multiple overrides at once', () => {
    const json = buildRemoteConfigJson(fullConfig, {
      tasksProject: ['CLAU'],
      noNotes: true,
      noSdAdmin: true,
    });
    const parsed = JSON.parse(json) as ParsedRemoteConfig;
    expect(parsed.scope!.projects!.allowedSlugs).toEqual(['CLAU']);
    expect(parsed.scope!.storage).toEqual({ mode: 'none' });
    expect(parsed.scope!.sdAdmin).toBeUndefined();
  });

  it('returns valid JSON', () => {
    const json = buildRemoteConfigJson(fullConfig);
    expect(() => {
      JSON.parse(json);
    }).not.toThrow();
  });
});

// ─── buildConfigWriteCommand ──────────────────────────────────────────────

describe('buildConfigWriteCommand', () => {
  const configJson = '{"version":2,"profileId":"test"}';
  const remotePath = '/home/user/.config/notecove/.notecove';

  it('includes mkdir -p for the parent directory', () => {
    const cmd = buildConfigWriteCommand(configJson, remotePath);
    expect(cmd).toContain('mkdir -p');
    expect(cmd).toContain('/home/user/.config/notecove');
  });

  it('backs up existing .notecove to .notecove.bak', () => {
    const cmd = buildConfigWriteCommand(configJson, remotePath);
    expect(cmd).toContain('.notecove.bak');
  });

  it('uses base64 encoding for safe payload transfer', () => {
    const cmd = buildConfigWriteCommand(configJson, remotePath);
    // Should contain base64-encoded payload
    const b64 = Buffer.from(configJson).toString('base64');
    expect(cmd).toContain(b64);
    // Should decode on remote
    expect(cmd).toMatch(/base64\s+(-d|--decode)/);
  });

  it('sets file permissions to 0600', () => {
    const cmd = buildConfigWriteCommand(configJson, remotePath);
    expect(cmd).toContain('chmod 600');
  });

  it('uses $HOME expansion for tilde paths', () => {
    const tildeRemotePath = '~/.config/notecove/.notecove';
    const cmd = buildConfigWriteCommand(configJson, tildeRemotePath);
    expect(cmd).toContain('$HOME');
    expect(cmd).not.toMatch(/"~\//);
  });
});

// ─── buildConfigCleanupCommand ────────────────────────────────────────────

describe('buildConfigCleanupCommand', () => {
  const remotePath = '/home/user/.config/notecove/.notecove';

  it('removes the .notecove file', () => {
    const cmd = buildConfigCleanupCommand(remotePath);
    expect(cmd).toContain(`rm -f "${remotePath}"`);
  });

  it('restores .notecove.bak if it exists', () => {
    const cmd = buildConfigCleanupCommand(remotePath);
    expect(cmd).toContain('.notecove.bak');
    expect(cmd).toContain('mv');
  });

  it('uses $HOME expansion for tilde paths', () => {
    const tildeRemotePath = '~/.config/notecove/.notecove';
    const cmd = buildConfigCleanupCommand(tildeRemotePath);
    expect(cmd).toContain('$HOME');
    expect(cmd).not.toMatch(/"~\//);
  });
});

// ─── buildControlMasterOpts ───────────────────────────────────────────────

describe('buildControlMasterOpts', () => {
  it('includes ControlMaster=auto', () => {
    const opts = buildControlMasterOpts('/tmp/nc-cm.sock');
    expect(opts.join(' ')).toContain('ControlMaster=auto');
  });

  it('includes the given socket path as ControlPath', () => {
    const opts = buildControlMasterOpts('/tmp/nc-cm-test.sock');
    expect(opts.join(' ')).toContain('ControlPath=/tmp/nc-cm-test.sock');
  });

  it('includes ControlPersist', () => {
    const opts = buildControlMasterOpts('/tmp/nc-cm.sock');
    expect(opts.join(' ')).toContain('ControlPersist=');
  });

  it('returns tokens as separate argv elements (no shell splitting needed)', () => {
    const opts = buildControlMasterOpts('/tmp/nc-cm.sock');
    // Each -o and its value should be separate elements
    expect(opts).toContain('-o');
    expect(opts.filter((t) => t === '-o').length).toBe(3);
  });
});

// ─── serveCommand flag wiring ─────────────────────────────────────────────

describe('serveCommand flag wiring', () => {
  it('has --with-auth option registered', () => {
    const optNames = serveCommand.options.map((o) => o.long);
    expect(optNames).toContain('--with-auth');
  });

  it('has --tasks-project option for scope restriction', () => {
    const optNames = serveCommand.options.map((o) => o.long);
    expect(optNames).toContain('--tasks-project');
  });

  it('has --no-notes option for stripping notes access', () => {
    const optNames = serveCommand.options.map((o) => o.long);
    expect(optNames).toContain('--no-notes');
  });

  it('has --no-sd-admin option for stripping SD admin', () => {
    const optNames = serveCommand.options.map((o) => o.long);
    expect(optNames).toContain('--no-sd-admin');
  });

  it('--with-auth help text describes auth forwarding', () => {
    const opt = serveCommand.options.find((o) => o.long === '--with-auth');
    expect(opt?.description).toMatch(/auth|config/i);
  });

  it('--tasks-project help text clarifies restriction semantics', () => {
    const opt = serveCommand.options.find((o) => o.long === '--tasks-project');
    expect(opt?.description).toMatch(/restrict/i);
  });

  it('has --reconnect-attempts option to limit reconnect loops', () => {
    const optNames = serveCommand.options.map((o) => o.long);
    expect(optNames).toContain('--reconnect-attempts');
  });

  it('--reconnect-attempts default is 0 (infinite)', () => {
    const opt = serveCommand.options.find((o) => o.long === '--reconnect-attempts');
    expect(opt?.defaultValue).toBe(0);
  });
});

// ─── buildSetupScript ─────────────────────────────────────────────────────

describe('buildSetupScript', () => {
  it('includes platform detection and NC_PLATFORM/NC_HOME output', () => {
    const script = buildSetupScript({ instanceId: 'abc123' });
    expect(script).toContain('uname -s');
    expect(script).toContain('NC_PLATFORM=');
    expect(script).toContain('NC_HOME=');
    expect(script).toContain("printf 'NC_PLATFORM=%s");
    expect(script).toContain("printf 'NC_HOME=%s");
  });

  it('creates socket and instances directories', () => {
    const script = buildSetupScript({ instanceId: 'abc123' });
    expect(script).toContain('NC_SOCKET_DIR');
    expect(script).toContain('NC_INSTANCES_DIR');
    expect(script).toContain('mkdir -p');
  });

  it('uses Darwin-specific paths for macOS', () => {
    const script = buildSetupScript({ instanceId: 'abc123' });
    expect(script).toContain('Library/Application Support/Notecove');
  });

  it('uses XDG paths for Linux', () => {
    const script = buildSetupScript({ instanceId: 'abc123' });
    expect(script).toContain('.config/notecove');
  });

  it('always includes the CLI version-check/probe section — CLI install now happens as a separate step (maybeInstallRemoteCli), not embedded in this script', () => {
    const script = buildSetupScript({ instanceId: 'abc123' });
    expect(script).toContain('NC_CLI_PATH=');
    expect(script).toContain('which notecove');
    expect(script).not.toContain('node --version');
    expect(script).not.toContain('NC_LIB=');
    expect(script).not.toContain('cli.cjs');
  });

  it('includes .notecove write section when authConfigJson is provided', () => {
    const configJson = '{"version":2}';
    const b64 = Buffer.from(configJson).toString('base64');
    const script = buildSetupScript({ instanceId: 'abc123', authConfigJson: configJson });
    expect(script).toContain('NC_CONFIG=');
    expect(script).toContain('.notecove');
    expect(script).toContain(b64);
    expect(script).toContain('chmod 600');
  });

  it('backs up existing .notecove before overwriting', () => {
    const script = buildSetupScript({ instanceId: 'abc123', authConfigJson: '{"v":2}' });
    expect(script).toContain('.notecove.bak');
    expect(script).toContain('cp');
  });

  it('does not include .notecove write when authConfigJson is omitted', () => {
    const script = buildSetupScript({ instanceId: 'abc123' });
    expect(script).not.toContain('NC_CONFIG=');
  });

  it('starts with shebang and set -e', () => {
    const script = buildSetupScript({ instanceId: 'abc123' });
    expect(script).toMatch(/^#!\/usr\/bin\/env bash/);
    expect(script).toContain('set -e');
  });

  it('removes stale socket file so SSH -R bind does not fail on reconnect', () => {
    const script = buildSetupScript({ instanceId: 'abc123' });
    expect(script).toContain('rm -f "$NC_SOCKET_DIR/abc123.sock"');
  });
});

// ─── maybeInstallRemoteCli ─────────────────────────────────────────────────

describe('maybeInstallRemoteCli', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('is a no-op when installCli is not set', async () => {
    const result = await maybeInstallRemoteCli('user@host', [], {});
    expect(result).toBeUndefined();
    expect(mockInstallCliOnRemote).not.toHaveBeenCalled();
  });

  it('calls installCliOnRemote with the resolved repoRoot, the given extraSSHOpts (e.g. the ControlMaster socket opts), autoAcceptBootstrap, and force passed through', async () => {
    mockFindRepoRoot.mockReturnValue('/repo');
    mockInstallCliOnRemote.mockResolvedValue({
      nodePath: '/usr/bin/node',
      cliPath: '/home/user/.local/bin/notecove',
    });

    const result = await maybeInstallRemoteCli(
      'user@host',
      ['-o', 'ControlMaster=auto', '-o', 'ControlPath=/tmp/cm.sock'],
      { installCli: true, force: true }
    );

    expect(mockInstallCliOnRemote).toHaveBeenCalledWith({
      sshHost: 'user@host',
      extraSSHOpts: ['-o', 'ControlMaster=auto', '-o', 'ControlPath=/tmp/cm.sock'],
      repoRoot: '/repo',
      autoAcceptBootstrap: true,
      force: true,
    });
    expect(result).toEqual({
      nodePath: '/usr/bin/node',
      cliPath: '/home/user/.local/bin/notecove',
    });
  });

  it('passes repoRoot: null (instead of failing) when run outside any monorepo checkout', async () => {
    mockFindRepoRoot.mockImplementation(() => {
      throw new Error('Cannot locate repo root (pnpm-workspace.yaml) above /outside');
    });
    mockInstallCliOnRemote.mockResolvedValue({
      nodePath: '/usr/bin/node',
      cliPath: '/home/user/.local/bin/notecove',
    });

    await maybeInstallRemoteCli('user@host', [], { installCli: true });

    expect(mockInstallCliOnRemote).toHaveBeenCalledWith(
      expect.objectContaining({ repoRoot: null })
    );
  });

  it('re-throws an error from findRepoRoot that is not the "not found" case', async () => {
    mockFindRepoRoot.mockImplementation(() => {
      throw new Error('EACCES: permission denied');
    });

    await expect(maybeInstallRemoteCli('user@host', [], { installCli: true })).rejects.toThrow(
      'EACCES'
    );
    expect(mockInstallCliOnRemote).not.toHaveBeenCalled();
  });
});

// ─── parseSetupOutput ─────────────────────────────────────────────────────

describe('parseSetupOutput', () => {
  it('parses NC_PLATFORM from stdout', () => {
    const result = parseSetupOutput('NC_PLATFORM=Darwin\nNC_HOME=/Users/drew\n');
    expect(result.platform).toBe('Darwin');
  });

  it('parses NC_HOME from stdout', () => {
    const result = parseSetupOutput('NC_PLATFORM=Linux\nNC_HOME=/home/testuser\n');
    expect(result.homeDir).toBe('/home/testuser');
  });

  it('defaults platform to Linux when NC_PLATFORM is missing', () => {
    const result = parseSetupOutput('NC_HOME=/home/testuser\n');
    expect(result.platform).toBe('Linux');
  });

  it('defaults homeDir to ~ when NC_HOME is missing', () => {
    const result = parseSetupOutput('NC_PLATFORM=Linux\n');
    expect(result.homeDir).toBe('~');
  });

  it('ignores non-NC_ lines (stderr-like messages mixed in)', () => {
    const output = '✓ notecove 0.3.9 installed\nNC_PLATFORM=Linux\nNC_HOME=/home/user\n';
    const result = parseSetupOutput(output);
    expect(result.platform).toBe('Linux');
    expect(result.homeDir).toBe('/home/user');
  });
});

// ─── print-only --with-auth output ────────────────────────────────────────

describe('print-only --with-auth output', () => {
  let consoleSpy: jest.SpyInstance;
  let output: string;

  beforeEach(() => {
    output = '';
    consoleSpy = jest.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      output += args.map(String).join(' ') + '\n';
    });
  });

  afterEach(() => {
    consoleSpy.mockRestore();
  });

  it('includes base64 config and omits notecove init when --with-auth', async () => {
    // runPrintOnly is not exported, but we can test via serveCommand.parseAsync
    // Since listInstances is mocked, this will work
    await serveCommand.parseAsync(['--with-auth'], { from: 'user' });

    // Should contain base64 (config copy step)
    expect(output).toContain('base64');
    // Should NOT contain 'notecove init'
    expect(output).not.toContain('notecove init');
    // Should contain auth-related messaging
    expect(output).toMatch(/auth|config/i);
  });

  it('includes backup instruction when --with-auth', async () => {
    await serveCommand.parseAsync(['--with-auth'], { from: 'user' });

    expect(output).toContain('.notecove.bak');
  });
});
