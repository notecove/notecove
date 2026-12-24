/**
 * Tests for the remote install management preload API (Phase 7).
 */

const mockInvoke = jest.fn();

jest.mock('electron', () => ({
  ipcRenderer: {
    invoke: mockInvoke,
  },
}));

import { remoteInstallManagementApi } from '../api/remote-install-management-api';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('remoteInstallManagementApi', () => {
  it('list invokes remoteInstalls:list and returns the result', async () => {
    const installs = [
      { id: 'a', sshHost: 'host-a', kind: 'cli', lastDeployedVersion: '1.0.0', lastDeployedAt: 1 },
    ];
    mockInvoke.mockResolvedValue({ installs });

    const result = await remoteInstallManagementApi.list();

    expect(mockInvoke).toHaveBeenCalledWith('remoteInstalls:list');
    expect(result).toEqual({ installs });
  });

  it('upgrade invokes remoteInstalls:upgrade with the id and returns the result', async () => {
    mockInvoke.mockResolvedValue({ success: true });

    const result = await remoteInstallManagementApi.upgrade('record-1');

    expect(mockInvoke).toHaveBeenCalledWith('remoteInstalls:upgrade', { id: 'record-1' });
    expect(result).toEqual({ success: true });
  });

  it('remove invokes remoteInstalls:remove with the id and returns the result', async () => {
    mockInvoke.mockResolvedValue({ success: true });

    const result = await remoteInstallManagementApi.remove('record-1');

    expect(mockInvoke).toHaveBeenCalledWith('remoteInstalls:remove', { id: 'record-1' });
    expect(result).toEqual({ success: true });
  });

  it('getStale invokes remoteInstalls:getStale and returns the result', async () => {
    const installs = [
      { id: 'a', sshHost: 'host-a', kind: 'cli', lastDeployedVersion: '1.0.0', lastDeployedAt: 1 },
    ];
    mockInvoke.mockResolvedValue({ installs });

    const result = await remoteInstallManagementApi.getStale();

    expect(mockInvoke).toHaveBeenCalledWith('remoteInstalls:getStale');
    expect(result).toEqual({ installs });
  });

  it('snooze invokes remoteInstalls:snooze with the id and returns the result', async () => {
    mockInvoke.mockResolvedValue({ success: true });

    const result = await remoteInstallManagementApi.snooze('record-1');

    expect(mockInvoke).toHaveBeenCalledWith('remoteInstalls:snooze', { id: 'record-1' });
    expect(result).toEqual({ success: true });
  });
});
