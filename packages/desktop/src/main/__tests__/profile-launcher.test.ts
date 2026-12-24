/**
 * Tests for profile-launcher — spawning a second Electron instance alongside the current one.
 */

import type { ChildProcess } from 'child_process';

// Mock child_process before importing the module under test
const mockUnref = jest.fn();
const mockSpawn = jest.fn().mockReturnValue({ unref: mockUnref } as unknown as ChildProcess);

jest.mock('child_process', () => ({
  spawn: mockSpawn,
}));

// Mock ProfileLock
const mockIsLocked = jest.fn();
jest.mock('@notecove/shared', () => ({
  ProfileLock: jest.fn().mockImplementation(() => ({
    isLocked: mockIsLocked,
  })),
}));

// Mock NodeFileSystemAdapter
jest.mock('../storage/node-fs-adapter', () => ({
  NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({})),
}));

import { launchProfileAlongside, isProfileLocked } from '../profile-launcher';

describe('launchProfileAlongside', () => {
  const originalArgv = process.argv;
  const originalExecPath = process.execPath;
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSpawn.mockReturnValue({ unref: mockUnref } as unknown as ChildProcess);
  });

  afterEach(() => {
    process.argv = originalArgv;
    Object.defineProperty(process, 'execPath', { value: originalExecPath, writable: true });
    process.env = originalEnv;
  });

  it('spawns with process.execPath as the executable', () => {
    Object.defineProperty(process, 'execPath', {
      value: '/path/to/electron',
      writable: true,
    });
    process.argv = ['/path/to/electron', 'dist-electron/main/index.js'];

    launchProfileAlongside('profile-abc');

    expect(mockSpawn).toHaveBeenCalledWith(
      '/path/to/electron',
      expect.any(Array),
      expect.any(Object)
    );
  });

  it('includes --profile-id=<id> in the child args', () => {
    process.argv = ['/path/to/electron', 'dist-electron/main/index.js'];

    launchProfileAlongside('target-profile-id');

    const spawnArgs = mockSpawn.mock.calls[0] as [string, string[], object];
    expect(spawnArgs[1]).toContain('--profile-id=target-profile-id');
  });

  it('strips any existing --profile-id arg from parent argv', () => {
    process.argv = ['/path/to/electron', 'dist-electron/main/index.js', '--profile-id=old-profile'];

    launchProfileAlongside('new-profile');

    const spawnArgs = mockSpawn.mock.calls[0] as [string, string[], object];
    const args = spawnArgs[1];
    const profileIdArgs = args.filter((a) => a.startsWith('--profile-id='));
    expect(profileIdArgs).toHaveLength(1);
    expect(profileIdArgs[0]).toBe('--profile-id=new-profile');
  });

  it('spawns with detached: true', () => {
    process.argv = ['/path/to/electron'];

    launchProfileAlongside('profile-abc');

    const spawnOpts = mockSpawn.mock.calls[0]?.[2] as { detached: boolean };
    expect(spawnOpts.detached).toBe(true);
  });

  it('spawns with stdio: ignore', () => {
    process.argv = ['/path/to/electron'];

    launchProfileAlongside('profile-abc');

    const spawnOpts = mockSpawn.mock.calls[0]?.[2] as { stdio: string };
    expect(spawnOpts.stdio).toBe('ignore');
  });

  it('clears ELECTRON_RENDERER_URL in the child env', () => {
    process.env = { ...process.env, ELECTRON_RENDERER_URL: 'http://localhost:5173' };
    process.argv = ['/path/to/electron'];

    launchProfileAlongside('profile-abc');

    const spawnOpts = mockSpawn.mock.calls[0]?.[2] as { env: NodeJS.ProcessEnv };
    expect(spawnOpts.env?.['ELECTRON_RENDERER_URL']).toBe('');
  });

  it('does not include ELECTRON_RENDERER_URL in child env when parent has none', () => {
    const envWithoutUrl = { ...process.env };
    delete envWithoutUrl['ELECTRON_RENDERER_URL'];
    process.env = envWithoutUrl;
    process.argv = ['/path/to/electron'];

    launchProfileAlongside('profile-abc');

    const spawnOpts = mockSpawn.mock.calls[0]?.[2] as { env: NodeJS.ProcessEnv };
    // Either absent or empty string is acceptable — must not be a live dev server URL
    expect(spawnOpts.env?.['ELECTRON_RENDERER_URL'] ?? '').toBe('');
  });

  it('calls unref() on the spawned child process', () => {
    process.argv = ['/path/to/electron'];

    launchProfileAlongside('profile-abc');

    expect(mockUnref).toHaveBeenCalledTimes(1);
  });
});

describe('isProfileLocked', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns true when the profile data directory is locked', async () => {
    mockIsLocked.mockResolvedValue(true);

    const result = await isProfileLocked('/app-data', 'profile-123');

    expect(result).toBe(true);
  });

  it('returns false when the profile data directory is not locked', async () => {
    mockIsLocked.mockResolvedValue(false);

    const result = await isProfileLocked('/app-data', 'profile-123');

    expect(result).toBe(false);
  });

  it('calls isLocked with the correct profile data directory', async () => {
    mockIsLocked.mockResolvedValue(false);

    await isProfileLocked('/app-data', 'profile-abc');

    // Profile data dir is <appDataDir>/profiles/<profileId>
    expect(mockIsLocked).toHaveBeenCalledWith(expect.stringContaining('profile-abc'));
  });
});
