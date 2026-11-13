/**
 * Tests for the remote CLI install IPC handler.
 *
 * Drives `installCliOnRemote` (from `@notecove/cli/lib`) in-process, streams progress
 * via `broadcastToAll`, and on success upserts a `RemoteCliInstallRecord` into the
 * remote-install registry (AppConfig.remoteInstalls). On failure, no record is upserted
 * and the error is forwarded as a distinguishable progress event.
 */
import type { HandlerContext } from '../types';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

const mockInstallCliOnRemote = jest.fn();
jest.mock('@notecove/cli/lib', () => ({
  installCliOnRemote: (...args: unknown[]) => mockInstallCliOnRemote(...args),
  CLI_VERSION: '9.9.9-test',
}));

jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn(() => 'generated-id'),
}));

import {
  registerRemoteCliInstallHandlers,
  performRemoteCliInstall,
} from '../remote-cli-install-handlers';
import { ipcMain } from 'electron';
import { createMockConfigManager } from '../../__tests__/handlers/test-utils';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;

describe('Remote CLI Install Handler', () => {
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
    registerRemoteCliInstallHandlers(mockContext);
    const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
      string,
      (...args: unknown[]) => unknown,
    ][];
    const call = calls.find(([channel]) => channel === 'remoteCliInstall:install');
    if (!call) throw new Error('Handler not registered: remoteCliInstall:install');
    return call[1];
  }

  it('registers the remoteCliInstall:install channel', () => {
    registerRemoteCliInstallHandlers(mockContext);
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'remoteCliInstall:install',
      expect.any(Function)
    );
  });

  it('forwards onProgress lines to broadcastToAll on the progress channel', async () => {
    mockInstallCliOnRemote.mockImplementation(
      async (opts: { onProgress?: (l: string) => void }) => {
        opts.onProgress?.('Checking for existing notecove on host…');
        return { cliPath: '/remote/bin/notecove' };
      }
    );

    const handler = getHandler();
    await handler(null, { sshHost: 'host.example.com' });

    expect(broadcastToAll).toHaveBeenCalledWith('remoteCliInstall:progress', {
      line: 'Checking for existing notecove on host…',
    });
  });

  it('upserts a RemoteCliInstallRecord into the registry on success', async () => {
    mockInstallCliOnRemote.mockResolvedValue({ cliPath: '/remote/bin/notecove' });
    mockConfigManager.get.mockResolvedValue(undefined);

    const handler = getHandler();
    const result = await handler(null, {
      sshHost: 'host.example.com',
      sshOpts: ['-p', '2222'],
    });

    expect(result).toEqual({ success: true });
    expect(mockConfigManager.set).toHaveBeenCalledWith('remoteInstalls', [
      {
        id: 'generated-id',
        sshHost: 'host.example.com',
        sshOpts: '-p 2222',
        kind: 'cli',
        lastDeployedVersion: '9.9.9-test',
        lastDeployedAt: expect.any(Number),
      },
    ]);
  });

  it('passes sshHost/extraSSHOpts/repoRoot/force through to installCliOnRemote', async () => {
    mockInstallCliOnRemote.mockResolvedValue({ cliPath: '/remote/bin/notecove' });

    const handler = getHandler();
    await handler(null, {
      sshHost: 'host.example.com',
      sshOpts: ['-p', '2222'],
      repoRoot: '/repo',
      force: true,
    });

    expect(mockInstallCliOnRemote).toHaveBeenCalledWith(
      expect.objectContaining({
        sshHost: 'host.example.com',
        extraSSHOpts: ['-p', '2222'],
        repoRoot: '/repo',
        force: true,
      })
    );
  });

  it('on failure, returns success=false with the error and does NOT upsert the registry', async () => {
    mockInstallCliOnRemote.mockRejectedValue(new Error('ssh: connection refused'));

    const handler = getHandler();
    const result = await handler(null, { sshHost: 'unreachable.example.com' });

    expect(result).toEqual({ success: false, error: 'ssh: connection refused' });
    expect(mockConfigManager.set).not.toHaveBeenCalled();
  });

  it('on failure, broadcasts a distinguishable error event on the progress channel', async () => {
    mockInstallCliOnRemote.mockRejectedValue(new Error('ssh: connection refused'));

    const handler = getHandler();
    await handler(null, { sshHost: 'unreachable.example.com' });

    expect(broadcastToAll).toHaveBeenCalledWith('remoteCliInstall:progress', {
      line: 'ssh: connection refused',
      error: true,
    });
  });

  describe('performRemoteCliInstall (reused by Phase 7 upgrade)', () => {
    it('upserts using the provided existingRecordId instead of generating a new one', async () => {
      mockInstallCliOnRemote.mockResolvedValue({ cliPath: '/remote/bin/notecove' });
      mockConfigManager.get.mockResolvedValue([
        {
          id: 'existing-id',
          sshHost: 'host.example.com',
          kind: 'cli',
          lastDeployedVersion: '1.0.0',
          lastDeployedAt: 1,
        },
      ]);

      const result = await performRemoteCliInstall(
        mockContext,
        { sshHost: 'host.example.com' },
        'existing-id'
      );

      expect(result).toEqual({ success: true });
      expect(mockConfigManager.set).toHaveBeenCalledWith('remoteInstalls', [
        {
          id: 'existing-id',
          sshHost: 'host.example.com',
          kind: 'cli',
          lastDeployedVersion: '9.9.9-test',
          lastDeployedAt: expect.any(Number),
        },
      ]);
    });

    it('falls back to a freshly generated id when no existingRecordId is given', async () => {
      mockInstallCliOnRemote.mockResolvedValue({ cliPath: '/remote/bin/notecove' });
      mockConfigManager.get.mockResolvedValue(undefined);

      await performRemoteCliInstall(mockContext, { sshHost: 'host.example.com' });

      expect(mockConfigManager.set).toHaveBeenCalledWith(
        'remoteInstalls',
        expect.arrayContaining([expect.objectContaining({ id: 'generated-id' })])
      );
    });
  });
});
