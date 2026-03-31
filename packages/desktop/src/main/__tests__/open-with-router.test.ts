/**
 * Tests for open-with-router.ts
 *
 * Covers:
 * - Returns false when no running instances
 * - Returns false when all instances are dead or unresponsive
 * - Sends file to single responsive instance and returns true
 * - Shows profile picker when multiple instances are responsive, sends to chosen
 * - Does not show picker when only one of N instances is responsive
 * - Returns false (falls through) when send fails
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0', focus: jest.fn() },
}));

jest.mock('../instance-registry', () => ({
  InstanceRegistry: {
    cleanupStale: jest.fn().mockResolvedValue(undefined),
    listInstances: jest.fn(),
    isInstanceAlive: jest.fn().mockReturnValue(true),
  },
}));

import { tryRouteFileToRunningInstance } from '../open-with-router';
import { InstanceRegistry } from '../instance-registry';
import type { RunningInstanceInfo } from '@notecove/shared/types/instance-types';

const { dialog } = jest.requireMock<{
  dialog: { showMessageBox: jest.Mock };
}>('electron');

const MockRegistry = InstanceRegistry as unknown as {
  cleanupStale: jest.Mock;
  listInstances: jest.Mock;
  isInstanceAlive: jest.Mock;
};

function makeInstance(overrides: Partial<RunningInstanceInfo> = {}): RunningInstanceInfo {
  return {
    instanceId: 'inst-1',
    profileId: 'profile-1',
    profileName: 'Default',
    pid: 12345,
    socketPath: '/tmp/notecove-inst-1.sock',
    startedAt: Date.now(),
    version: '0.3.0',
    ...overrides,
  };
}

describe('tryRouteFileToRunningInstance', () => {
  const mockSendFile = jest.fn().mockResolvedValue(undefined);
  const mockPing = jest.fn().mockResolvedValue(true);

  beforeEach(() => {
    jest.clearAllMocks();
    MockRegistry.cleanupStale.mockResolvedValue(undefined);
    MockRegistry.isInstanceAlive.mockReturnValue(true);
    mockSendFile.mockResolvedValue(undefined);
    mockPing.mockResolvedValue(true);
  });

  const opts = () => ({ sendFile: mockSendFile, ping: mockPing });

  it('returns false when no instances are registered', async () => {
    MockRegistry.listInstances.mockResolvedValue([]);

    const result = await tryRouteFileToRunningInstance('/tmp/x.md', opts());

    expect(result).toBe(false);
    expect(mockSendFile).not.toHaveBeenCalled();
  });

  it('returns false when all registered instances are dead (pid check)', async () => {
    MockRegistry.listInstances.mockResolvedValue([makeInstance()]);
    MockRegistry.isInstanceAlive.mockReturnValue(false);

    const result = await tryRouteFileToRunningInstance('/tmp/x.md', opts());

    expect(result).toBe(false);
    expect(mockPing).not.toHaveBeenCalled();
    expect(mockSendFile).not.toHaveBeenCalled();
  });

  it('returns false when alive instances fail the health check', async () => {
    MockRegistry.listInstances.mockResolvedValue([makeInstance()]);
    mockPing.mockResolvedValue(false);

    const result = await tryRouteFileToRunningInstance('/tmp/x.md', opts());

    expect(result).toBe(false);
    expect(mockSendFile).not.toHaveBeenCalled();
  });

  it('sends file to the single responsive instance and returns true', async () => {
    const inst = makeInstance({ socketPath: '/tmp/notecove-inst-1.sock' });
    MockRegistry.listInstances.mockResolvedValue([inst]);

    const result = await tryRouteFileToRunningInstance('/tmp/x.md', opts());

    expect(result).toBe(true);
    expect(mockSendFile).toHaveBeenCalledWith('/tmp/notecove-inst-1.sock', '/tmp/x.md');
  });

  it('shows a profile picker when multiple instances are responsive', async () => {
    const inst1 = makeInstance({ instanceId: 'a', profileName: 'Work', socketPath: '/tmp/a.sock' });
    const inst2 = makeInstance({
      instanceId: 'b',
      profileName: 'Personal',
      socketPath: '/tmp/b.sock',
    });
    MockRegistry.listInstances.mockResolvedValue([inst1, inst2]);
    dialog.showMessageBox.mockResolvedValue({ response: 1, checkboxChecked: false });

    const result = await tryRouteFileToRunningInstance('/tmp/x.md', opts());

    expect(dialog.showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({
        buttons: ['Work', 'Personal'],
      })
    );
    expect(result).toBe(true);
    // User chose index 1 → 'Personal' → inst2
    expect(mockSendFile).toHaveBeenCalledWith('/tmp/b.sock', '/tmp/x.md');
  });

  it('does not show picker when only one of N instances is responsive', async () => {
    const inst1 = makeInstance({ instanceId: 'a', profileName: 'Down', socketPath: '/tmp/a.sock' });
    const inst2 = makeInstance({ instanceId: 'b', profileName: 'Up', socketPath: '/tmp/b.sock' });
    MockRegistry.listInstances.mockResolvedValue([inst1, inst2]);
    mockPing.mockImplementation((socketPath: string) =>
      Promise.resolve(socketPath === '/tmp/b.sock')
    );

    const result = await tryRouteFileToRunningInstance('/tmp/x.md', opts());

    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    expect(result).toBe(true);
    expect(mockSendFile).toHaveBeenCalledWith('/tmp/b.sock', '/tmp/x.md');
  });

  it('does not show picker for a single alive instance even if another is dead (pid)', async () => {
    const dead = makeInstance({ instanceId: 'dead', profileName: 'Dead' });
    const alive = makeInstance({
      instanceId: 'alive',
      profileName: 'Alive',
      socketPath: '/tmp/alive.sock',
    });
    MockRegistry.listInstances.mockResolvedValue([dead, alive]);
    MockRegistry.isInstanceAlive.mockImplementation(
      (inst: RunningInstanceInfo) => inst.instanceId === 'alive'
    );

    const result = await tryRouteFileToRunningInstance('/tmp/x.md', opts());

    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    expect(result).toBe(true);
    expect(mockSendFile).toHaveBeenCalledWith('/tmp/alive.sock', '/tmp/x.md');
  });

  it('returns false when send fails, allowing normal startup to proceed', async () => {
    MockRegistry.listInstances.mockResolvedValue([makeInstance()]);
    mockSendFile.mockRejectedValue(new Error('connection refused'));

    const result = await tryRouteFileToRunningInstance('/tmp/x.md', opts());

    expect(result).toBe(false);
  });
});
