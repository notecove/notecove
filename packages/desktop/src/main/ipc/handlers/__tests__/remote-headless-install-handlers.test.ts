/**
 * Tests for the remote headless install IPC handler.
 *
 * Drives `installHeadlessOnRemote` (from `@notecove/cli/lib`) in-process, streams
 * progress via `broadcastToAll`, and on success upserts a `RemoteHeadlessInstallRecord`
 * into the remote-install registry (AppConfig.remoteInstalls). On failure, no record is
 * upserted and the error is forwarded as a distinguishable progress event.
 */
import type { HandlerContext } from '../types';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

const mockInstallHeadlessOnRemote = jest.fn();
jest.mock('@notecove/cli/lib', () => ({
  installHeadlessOnRemote: (...args: unknown[]) => mockInstallHeadlessOnRemote(...args),
  CLI_VERSION: '9.9.9-test',
}));

jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn(() => 'generated-id'),
}));

import {
  registerRemoteHeadlessInstallHandlers,
  performRemoteHeadlessInstall,
} from '../remote-headless-install-handlers';
import { ipcMain } from 'electron';
import { createMockConfigManager } from '../../__tests__/handlers/test-utils';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;

describe('Remote Headless Install Handler', () => {
  let mockConfigManager: ReturnType<typeof createMockConfigManager>;
  let broadcastToAll: jest.Mock;
  let mockContext: HandlerContext;

  beforeEach(() => {
    jest.clearAllMocks();
    mockConfigManager = createMockConfigManager();
    broadcastToAll = jest.fn();
    mockContext = {
      configManager: mockConfigManager,
      broadcastToAll,
    } as unknown as HandlerContext;
  });

  function getHandler() {
    registerRemoteHeadlessInstallHandlers(mockContext);
    const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
      string,
      (...args: unknown[]) => unknown,
    ][];
    const call = calls.find(([channel]) => channel === 'remoteHeadlessInstall:install');
    if (!call) throw new Error('Handler not registered: remoteHeadlessInstall:install');
    return call[1];
  }

  it('registers the remoteHeadlessInstall:install channel', () => {
    registerRemoteHeadlessInstallHandlers(mockContext);
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'remoteHeadlessInstall:install',
      expect.any(Function)
    );
  });

  it('forwards onProgress lines to broadcastToAll on the progress channel', async () => {
    mockInstallHeadlessOnRemote.mockImplementation(
      async (opts: { onProgress?: (l: string) => void }) => {
        opts.onProgress?.('Detecting remote platform for host…');
        return {
          platform: { platform: 'linux', arch: 'x64' },
          version: '9.9.9-test',
          remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
          remoteDataDir: '~/.notecove/headless/data',
        };
      }
    );

    const handler = getHandler();
    await handler(null, { sshHost: 'host.example.com' });

    expect(broadcastToAll).toHaveBeenCalledWith('remoteHeadlessInstall:progress', {
      line: 'Detecting remote platform for host…',
    });
  });

  it('upserts a RemoteHeadlessInstallRecord (profile by name) into the registry on success', async () => {
    mockInstallHeadlessOnRemote.mockResolvedValue({
      platform: { platform: 'linux', arch: 'x64' },
      version: '9.9.9-test',
      remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
      remoteDataDir: '~/.notecove/headless/data',
    });
    mockConfigManager.get.mockResolvedValue(undefined);

    const handler = getHandler();
    const result = await handler(null, {
      sshHost: 'host.example.com',
      sshOpts: ['-p', '2222'],
      profile: 'work',
    });

    expect(result).toEqual({ success: true });
    expect(mockConfigManager.set).toHaveBeenCalledWith('remoteInstalls', [
      {
        id: 'generated-id',
        sshHost: 'host.example.com',
        sshOpts: '-p 2222',
        kind: 'headless',
        profile: { name: 'work' },
        lastDeployedVersion: '9.9.9-test',
        lastDeployedAt: expect.any(Number),
      },
    ]);
  });

  it('upserts a RemoteHeadlessInstallRecord (profile by id) into the registry on success', async () => {
    mockInstallHeadlessOnRemote.mockResolvedValue({
      platform: { platform: 'linux', arch: 'x64' },
      version: '9.9.9-test',
      remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
      remoteDataDir: '~/.notecove/headless/data',
    });
    mockConfigManager.get.mockResolvedValue(undefined);

    const handler = getHandler();
    await handler(null, {
      sshHost: 'host.example.com',
      profileId: 'profile-123',
    });

    expect(mockConfigManager.set).toHaveBeenCalledWith(
      'remoteInstalls',
      expect.arrayContaining([expect.objectContaining({ profile: { id: 'profile-123' } })])
    );
  });

  it('passes sshHost/extraSSHOpts/repoRoot/profile through to installHeadlessOnRemote', async () => {
    mockInstallHeadlessOnRemote.mockResolvedValue({
      platform: { platform: 'linux', arch: 'x64' },
      version: '9.9.9-test',
      remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
      remoteDataDir: '~/.notecove/headless/data',
    });

    const handler = getHandler();
    await handler(null, {
      sshHost: 'host.example.com',
      sshOpts: ['-p', '2222'],
      repoRoot: '/repo',
      profile: 'work',
    });

    expect(mockInstallHeadlessOnRemote).toHaveBeenCalledWith(
      expect.objectContaining({
        sshHost: 'host.example.com',
        extraSSHOpts: ['-p', '2222'],
        repoRoot: '/repo',
        profile: 'work',
      })
    );
  });

  it('on failure, returns success=false with the error and does NOT upsert the registry', async () => {
    mockInstallHeadlessOnRemote.mockRejectedValue(new Error('ssh: connection refused'));

    const handler = getHandler();
    const result = await handler(null, { sshHost: 'unreachable.example.com' });

    expect(result).toEqual({ success: false, error: 'ssh: connection refused' });
    expect(mockConfigManager.set).not.toHaveBeenCalled();
  });

  it('on failure, broadcasts a distinguishable error event on the progress channel', async () => {
    mockInstallHeadlessOnRemote.mockRejectedValue(new Error('ssh: connection refused'));

    const handler = getHandler();
    await handler(null, { sshHost: 'unreachable.example.com' });

    expect(broadcastToAll).toHaveBeenCalledWith('remoteHeadlessInstall:progress', {
      line: 'ssh: connection refused',
      error: true,
    });
  });

  describe('performRemoteHeadlessInstall (reused by Phase 7 upgrade)', () => {
    it('upserts using the provided existingRecordId instead of generating a new one', async () => {
      mockInstallHeadlessOnRemote.mockResolvedValue({
        platform: { platform: 'linux', arch: 'x64' },
        version: '9.9.9-test',
        remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
        remoteDataDir: '~/.notecove/headless/data',
      });
      mockConfigManager.get.mockResolvedValue([
        {
          id: 'existing-id',
          sshHost: 'host.example.com',
          kind: 'headless',
          profile: { name: 'work' },
          lastDeployedVersion: '1.0.0',
          lastDeployedAt: 1,
        },
      ]);

      const result = await performRemoteHeadlessInstall(
        mockContext,
        { sshHost: 'host.example.com', profile: 'work' },
        'existing-id'
      );

      expect(result).toEqual({ success: true });
      expect(mockConfigManager.set).toHaveBeenCalledWith('remoteInstalls', [
        {
          id: 'existing-id',
          sshHost: 'host.example.com',
          kind: 'headless',
          profile: { name: 'work' },
          lastDeployedVersion: '9.9.9-test',
          lastDeployedAt: expect.any(Number),
        },
      ]);
    });

    it('falls back to a freshly generated id when no existingRecordId is given', async () => {
      mockInstallHeadlessOnRemote.mockResolvedValue({
        platform: { platform: 'linux', arch: 'x64' },
        version: '9.9.9-test',
        remoteBinaryPath: '~/.notecove/headless/current/notecove-headless',
        remoteDataDir: '~/.notecove/headless/data',
      });
      mockConfigManager.get.mockResolvedValue(undefined);

      await performRemoteHeadlessInstall(mockContext, { sshHost: 'host.example.com' });

      expect(mockConfigManager.set).toHaveBeenCalledWith(
        'remoteInstalls',
        expect.arrayContaining([expect.objectContaining({ id: 'generated-id' })])
      );
    });
  });
});
