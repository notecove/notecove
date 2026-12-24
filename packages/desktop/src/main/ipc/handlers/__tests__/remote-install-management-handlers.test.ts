/**
 * Tests for the remote install management IPC handlers (Phase 7).
 *
 * `remoteInstalls:list` returns the current registry; `remoteInstalls:upgrade` re-runs
 * Phase 5/6's install orchestration against an existing entry's host/opts/profile/kind,
 * reusing `performRemoteCliInstall`/`performRemoteHeadlessInstall` so the record is
 * updated in place (not duplicated); `remoteInstalls:remove` deletes the local
 * `RemoteInstallRecord` only — it never touches the remote host.
 */
import type { HandlerContext } from '../types';

const mockGetVersion = jest.fn();
jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
  app: {
    getVersion: () => mockGetVersion(),
  },
}));

const mockPerformRemoteCliInstall = jest.fn();
jest.mock('../remote-cli-install-handlers', () => ({
  performRemoteCliInstall: (...args: unknown[]) => mockPerformRemoteCliInstall(...args),
}));

const mockPerformRemoteHeadlessInstall = jest.fn();
jest.mock('../remote-headless-install-handlers', () => ({
  performRemoteHeadlessInstall: (...args: unknown[]) => mockPerformRemoteHeadlessInstall(...args),
}));

import { registerRemoteInstallManagementHandlers } from '../remote-install-management-handlers';
import { ipcMain } from 'electron';
import { createMockConfigManager } from '../../__tests__/handlers/test-utils';
import type { RemoteInstallRecord } from '../../../remote-install-registry';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;

describe('Remote Install Management Handlers', () => {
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

  function getHandler(channel: string) {
    registerRemoteInstallManagementHandlers(mockContext);
    const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
      string,
      (...args: unknown[]) => unknown,
    ][];
    const call = calls.find(([c]) => c === channel);
    if (!call) throw new Error(`Handler not registered: ${channel}`);
    return call[1];
  }

  it('registers the list, upgrade, remove, getStale, and snooze channels', () => {
    registerRemoteInstallManagementHandlers(mockContext);
    expect(mockIpcMain.handle).toHaveBeenCalledWith('remoteInstalls:list', expect.any(Function));
    expect(mockIpcMain.handle).toHaveBeenCalledWith('remoteInstalls:upgrade', expect.any(Function));
    expect(mockIpcMain.handle).toHaveBeenCalledWith('remoteInstalls:remove', expect.any(Function));
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'remoteInstalls:getStale',
      expect.any(Function)
    );
    expect(mockIpcMain.handle).toHaveBeenCalledWith('remoteInstalls:snooze', expect.any(Function));
  });

  describe('remoteInstalls:list', () => {
    it('returns the current registry', async () => {
      const records: RemoteInstallRecord[] = [
        {
          id: 'a',
          sshHost: 'host-a',
          kind: 'cli',
          lastDeployedVersion: '1.0.0',
          lastDeployedAt: 1,
        },
      ];
      mockConfigManager.get.mockResolvedValue(records);

      const handler = getHandler('remoteInstalls:list');
      const result = await handler(null);

      expect(result).toEqual({ installs: records });
    });

    it('normalizes an undefined registry to an empty array', async () => {
      mockConfigManager.get.mockResolvedValue(undefined);

      const handler = getHandler('remoteInstalls:list');
      const result = await handler(null);

      expect(result).toEqual({ installs: [] });
    });
  });

  describe('remoteInstalls:upgrade', () => {
    it('re-runs performRemoteCliInstall against a cli-kind entry, reusing its id/host/opts', async () => {
      mockConfigManager.get.mockResolvedValue([
        {
          id: 'cli-record-1',
          sshHost: 'host-a',
          sshOpts: '-p 2222',
          kind: 'cli',
          lastDeployedVersion: '1.0.0',
          lastDeployedAt: 1,
        },
      ]);
      mockPerformRemoteCliInstall.mockResolvedValue({ success: true });

      const handler = getHandler('remoteInstalls:upgrade');
      const result = await handler(null, { id: 'cli-record-1' });

      expect(result).toEqual({ success: true });
      expect(mockPerformRemoteCliInstall).toHaveBeenCalledWith(
        mockContext,
        { sshHost: 'host-a', sshOpts: ['-p', '2222'] },
        'cli-record-1'
      );
      expect(mockPerformRemoteHeadlessInstall).not.toHaveBeenCalled();
    });

    it('re-runs performRemoteHeadlessInstall against a headless-kind entry, reusing its id/host/opts/profile (by name)', async () => {
      mockConfigManager.get.mockResolvedValue([
        {
          id: 'headless-record-1',
          sshHost: 'host-b',
          kind: 'headless',
          profile: { name: 'work' },
          lastDeployedVersion: '1.0.0',
          lastDeployedAt: 1,
        },
      ]);
      mockPerformRemoteHeadlessInstall.mockResolvedValue({ success: true });

      const handler = getHandler('remoteInstalls:upgrade');
      const result = await handler(null, { id: 'headless-record-1' });

      expect(result).toEqual({ success: true });
      expect(mockPerformRemoteHeadlessInstall).toHaveBeenCalledWith(
        mockContext,
        { sshHost: 'host-b', profile: 'work' },
        'headless-record-1'
      );
      expect(mockPerformRemoteCliInstall).not.toHaveBeenCalled();
    });

    it('re-runs performRemoteHeadlessInstall against a headless-kind entry, reusing its profile (by id)', async () => {
      mockConfigManager.get.mockResolvedValue([
        {
          id: 'headless-record-2',
          sshHost: 'host-c',
          kind: 'headless',
          profile: { id: 'profile-xyz' },
          lastDeployedVersion: '1.0.0',
          lastDeployedAt: 1,
        },
      ]);
      mockPerformRemoteHeadlessInstall.mockResolvedValue({ success: true });

      const handler = getHandler('remoteInstalls:upgrade');
      await handler(null, { id: 'headless-record-2' });

      expect(mockPerformRemoteHeadlessInstall).toHaveBeenCalledWith(
        mockContext,
        { sshHost: 'host-c', profileId: 'profile-xyz' },
        'headless-record-2'
      );
    });

    it('returns success=false when no entry matches the given id', async () => {
      mockConfigManager.get.mockResolvedValue([]);

      const handler = getHandler('remoteInstalls:upgrade');
      const result = await handler(null, { id: 'missing-id' });

      expect(result).toEqual({
        success: false,
        error: "No remote install found with id 'missing-id'",
      });
      expect(mockPerformRemoteCliInstall).not.toHaveBeenCalled();
      expect(mockPerformRemoteHeadlessInstall).not.toHaveBeenCalled();
    });
  });

  describe('remoteInstalls:remove', () => {
    it('removes the matching entry from the registry and does not contact the remote host', async () => {
      mockConfigManager.get.mockResolvedValue([
        {
          id: 'a',
          sshHost: 'host-a',
          kind: 'cli',
          lastDeployedVersion: '1.0.0',
          lastDeployedAt: 1,
        },
        {
          id: 'b',
          sshHost: 'host-b',
          kind: 'cli',
          lastDeployedVersion: '1.0.0',
          lastDeployedAt: 1,
        },
      ]);

      const handler = getHandler('remoteInstalls:remove');
      const result = await handler(null, { id: 'a' });

      expect(result).toEqual({ success: true });
      expect(mockConfigManager.set).toHaveBeenCalledWith('remoteInstalls', [
        {
          id: 'b',
          sshHost: 'host-b',
          kind: 'cli',
          lastDeployedVersion: '1.0.0',
          lastDeployedAt: 1,
        },
      ]);
      expect(mockPerformRemoteCliInstall).not.toHaveBeenCalled();
      expect(mockPerformRemoteHeadlessInstall).not.toHaveBeenCalled();
    });
  });

  describe('remoteInstalls:getStale', () => {
    it('returns entries older than the current app version, excluding snoozed ones', async () => {
      mockGetVersion.mockReturnValue('1.1.0');
      mockConfigManager.get.mockImplementation((key: string) => {
        if (key === 'remoteInstalls') {
          return Promise.resolve([
            {
              id: 'a',
              sshHost: 'host-a',
              kind: 'cli',
              lastDeployedVersion: '1.0.0',
              lastDeployedAt: 1,
            },
            {
              id: 'b',
              sshHost: 'host-b',
              kind: 'cli',
              lastDeployedVersion: '1.1.0',
              lastDeployedAt: 1,
            },
          ]);
        }
        if (key === 'remoteInstallUpgradeSnoozes') {
          return Promise.resolve({ a: Date.now() });
        }
        return Promise.resolve(undefined);
      });

      const handler = getHandler('remoteInstalls:getStale');
      const result = await handler(null);

      expect(result).toEqual({ installs: [] });
    });

    it('includes a stale, non-snoozed entry', async () => {
      mockGetVersion.mockReturnValue('1.1.0');
      const record = {
        id: 'a',
        sshHost: 'host-a',
        kind: 'cli',
        lastDeployedVersion: '1.0.0',
        lastDeployedAt: 1,
      };
      mockConfigManager.get.mockImplementation((key: string) => {
        if (key === 'remoteInstalls') return Promise.resolve([record]);
        if (key === 'remoteInstallUpgradeSnoozes') return Promise.resolve(undefined);
        return Promise.resolve(undefined);
      });

      const handler = getHandler('remoteInstalls:getStale');
      const result = await handler(null);

      expect(result).toEqual({ installs: [record] });
    });
  });

  describe('remoteInstalls:snooze', () => {
    it('records a snooze timestamp for the given entry id and preserves existing snoozes', async () => {
      mockConfigManager.get.mockResolvedValue({ existing: 123 });

      const handler = getHandler('remoteInstalls:snooze');
      const result = await handler(null, { id: 'entry-1' });

      expect(result).toEqual({ success: true });
      expect(mockConfigManager.set).toHaveBeenCalledWith(
        'remoteInstallUpgradeSnoozes',
        expect.objectContaining({ existing: 123, 'entry-1': expect.any(Number) })
      );
    });
  });
});
