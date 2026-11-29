/**
 * IPC handlers for the retroactive orphaned-SD cleanup flow (GH #59): verify a folder the user
 * points at via the native picker, then back it up and delete it.
 */

const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
jest.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...args: unknown[]) => Promise<unknown>) => handlers.set(ch, fn),
    removeHandler: (ch: string) => handlers.delete(ch),
  },
}));

const verifyOrphanSd = jest.fn();
class FakeOrphanSdVerificationError extends Error {
  constructor(
    readonly reason: string,
    message: string
  ) {
    super(message);
    this.name = 'OrphanSdVerificationError';
  }
}
jest.mock('../../../storage/sd-orphan-verify', () => ({
  verifyOrphanSd: (...args: unknown[]) => verifyOrphanSd(...args),
  OrphanSdVerificationError: FakeOrphanSdVerificationError,
}));

const backupAndDeleteSd = jest.fn();
const resolveBackupFolderName = jest.fn();
jest.mock('@notecove/shared', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@notecove/shared');
  return {
    ...actual,
    backupAndDeleteSd: (...args: unknown[]) => backupAndDeleteSd(...args),
    resolveBackupFolderName: (...args: unknown[]) => resolveBackupFolderName(...args),
  };
});

const getSdFileSystem = jest.fn(() => 'fake-fs');
jest.mock('../../../storage/sd-file-system', () => ({
  getSdFileSystem: () => getSdFileSystem(),
}));

import {
  registerSdOrphanCleanupHandlers,
  unregisterSdOrphanCleanupHandlers,
} from '../../handlers/sd-orphan-cleanup-handlers';
import * as nodePath from 'path';

/** Converts a POSIX-style literal to the host path format (a no-op on macOS/Linux). */
const nativePath = (p: string): string => nodePath.normalize(p);

describe('SD orphan cleanup handlers', () => {
  const getStorageDir = jest.fn();
  const getSyncStatus = jest.fn();
  const ctx = {
    database: { getStorageDir },
    getSyncStatus,
  } as never;
  const event = {} as never;

  beforeEach(() => {
    handlers.clear();
    jest.clearAllMocks();
    getSdFileSystem.mockReturnValue('fake-fs');
    registerSdOrphanCleanupHandlers(ctx);
  });

  it('registers and unregisters all channels', () => {
    expect([...handlers.keys()].sort()).toEqual(['sd:deleteOrphanSdNow', 'sd:verifyOrphanSd']);
    unregisterSdOrphanCleanupHandlers();
    expect(handlers.size).toBe(0);
  });

  describe('sd:verifyOrphanSd', () => {
    it('verifies the path and reports the target SD as not registered (not feasible to check caught-up)', async () => {
      verifyOrphanSd.mockResolvedValue({
        sdId: 'old-id',
        targetSdId: 'new-id',
        direction: 'encrypt',
      });
      getStorageDir.mockResolvedValue(null);

      const result = await handlers.get('sd:verifyOrphanSd')!(event, '/path/to/orphan');

      expect(verifyOrphanSd).toHaveBeenCalledWith(
        'fake-fs',
        expect.any(Function),
        '/path/to/orphan'
      );
      expect(result).toEqual({
        sdId: 'old-id',
        targetSdId: 'new-id',
        direction: 'encrypt',
        targetRegistered: false,
        targetCaughtUp: null,
      });
    });

    it('checks the isRegistered predicate against the database', async () => {
      verifyOrphanSd.mockImplementation(
        async (_fs: unknown, isRegistered: (id: string) => Promise<boolean>) => {
          await isRegistered('some-id');
          return { sdId: 'old-id', targetSdId: 'new-id', direction: 'encrypt' };
        }
      );
      getStorageDir.mockResolvedValue(null);

      await handlers.get('sd:verifyOrphanSd')!(event, '/path');

      expect(getStorageDir).toHaveBeenCalledWith('some-id');
    });

    it('reports the target SD as registered and caught-up when it is', async () => {
      verifyOrphanSd.mockResolvedValue({
        sdId: 'old-id',
        targetSdId: 'new-id',
        direction: 'encrypt',
      });
      getStorageDir.mockImplementation(async (id: string) =>
        id === 'new-id' ? { id: 'new-id', name: 'New', path: '/new', created: 0 } : null
      );
      getSyncStatus.mockReturnValue({
        perSd: [{ sdId: 'new-id', pendingCount: 0, initialSyncComplete: true }],
      });

      const result = await handlers.get('sd:verifyOrphanSd')!(event, '/path');

      expect(result).toMatchObject({ targetRegistered: true, targetCaughtUp: true });
    });

    it('reports the target SD as registered but not caught-up', async () => {
      verifyOrphanSd.mockResolvedValue({
        sdId: 'old-id',
        targetSdId: 'new-id',
        direction: 'encrypt',
      });
      getStorageDir.mockImplementation(async (id: string) =>
        id === 'new-id' ? { id: 'new-id', name: 'New', path: '/new', created: 0 } : null
      );
      getSyncStatus.mockReturnValue({
        perSd: [{ sdId: 'new-id', pendingCount: 3, initialSyncComplete: true }],
      });

      const result = await handlers.get('sd:verifyOrphanSd')!(event, '/path');

      expect(result).toMatchObject({ targetRegistered: true, targetCaughtUp: false });
    });

    it('propagates verification failures', async () => {
      verifyOrphanSd.mockRejectedValue(
        new FakeOrphanSdVerificationError('not-migrated', 'no marker found')
      );

      await expect(handlers.get('sd:verifyOrphanSd')!(event, '/path')).rejects.toThrow(
        'no marker found'
      );
    });
  });

  describe('sd:deleteOrphanSdNow', () => {
    beforeEach(() => {
      verifyOrphanSd.mockResolvedValue({
        sdId: 'old-id',
        targetSdId: 'new-id',
        direction: 'encrypt',
      });
      resolveBackupFolderName.mockResolvedValue('orphan-backup-old-id');
      getStorageDir.mockResolvedValue(null);
    });

    it('re-verifies, computes a non-colliding backup subfolder, and backs up then deletes', async () => {
      const res = await handlers.get('sd:deleteOrphanSdNow')!(event, {
        sdPath: '/old/path/orphan',
        backupDestination: '/dest/parent',
      });

      expect(verifyOrphanSd).toHaveBeenCalledWith(
        'fake-fs',
        expect.any(Function),
        '/old/path/orphan'
      );
      expect(resolveBackupFolderName).toHaveBeenCalledWith('/dest/parent', 'orphan', 'old-id');
      expect(backupAndDeleteSd).toHaveBeenCalledWith(
        '/old/path/orphan',
        nativePath('/dest/parent/orphan-backup-old-id')
      );
      expect(res).toEqual({ status: 'deleted' });
    });

    it('rejects when backupDestination is missing', async () => {
      await expect(
        handlers.get('sd:deleteOrphanSdNow')!(event, {
          sdPath: '/old/path/orphan',
          backupDestination: '',
        })
      ).rejects.toThrow(/backup destination/i);
      expect(backupAndDeleteSd).not.toHaveBeenCalled();
    });

    it('rejects when sdPath is missing', async () => {
      await expect(
        handlers.get('sd:deleteOrphanSdNow')!(event, {
          sdPath: '',
          backupDestination: '/dest',
        })
      ).rejects.toThrow(/path/i);
      expect(verifyOrphanSd).not.toHaveBeenCalled();
    });

    it('propagates a failed re-verification without attempting the backup', async () => {
      verifyOrphanSd.mockRejectedValue(
        new FakeOrphanSdVerificationError('still-registered', 'now registered')
      );

      await expect(
        handlers.get('sd:deleteOrphanSdNow')!(event, {
          sdPath: '/old/path/orphan',
          backupDestination: '/dest/parent',
        })
      ).rejects.toThrow('now registered');
      expect(backupAndDeleteSd).not.toHaveBeenCalled();
    });

    it('refuses to delete when the target SD is registered but not caught up', async () => {
      getStorageDir.mockImplementation(async (id: string) =>
        id === 'new-id' ? { id: 'new-id', name: 'New', path: '/new', created: 0 } : null
      );
      getSyncStatus.mockReturnValue({
        perSd: [{ sdId: 'new-id', pendingCount: 3, initialSyncComplete: true }],
      });

      await expect(
        handlers.get('sd:deleteOrphanSdNow')!(event, {
          sdPath: '/old/path/orphan',
          backupDestination: '/dest/parent',
        })
      ).rejects.toThrow(/not.*caught up/i);
      expect(backupAndDeleteSd).not.toHaveBeenCalled();
    });

    it('deletes once the registered target SD is caught up', async () => {
      getStorageDir.mockImplementation(async (id: string) =>
        id === 'new-id' ? { id: 'new-id', name: 'New', path: '/new', created: 0 } : null
      );
      getSyncStatus.mockReturnValue({
        perSd: [{ sdId: 'new-id', pendingCount: 0, initialSyncComplete: true }],
      });

      const res = await handlers.get('sd:deleteOrphanSdNow')!(event, {
        sdPath: '/old/path/orphan',
        backupDestination: '/dest/parent',
      });

      expect(backupAndDeleteSd).toHaveBeenCalled();
      expect(res).toEqual({ status: 'deleted' });
    });

    it('proceeds when the target SD is not registered here (not checkable)', async () => {
      getStorageDir.mockResolvedValue(null);

      const res = await handlers.get('sd:deleteOrphanSdNow')!(event, {
        sdPath: '/old/path/orphan',
        backupDestination: '/dest/parent',
      });

      expect(backupAndDeleteSd).toHaveBeenCalled();
      expect(res).toEqual({ status: 'deleted' });
    });
  });
});
