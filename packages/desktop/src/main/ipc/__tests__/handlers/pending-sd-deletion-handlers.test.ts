/**
 * IPC handlers for the pending-deletion cleanup flow (thin wrappers over deleteSdNow / the repo).
 */

const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
const getPath = jest.fn((name: string) => `/mock/${name}`);
jest.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...args: unknown[]) => Promise<unknown>) => handlers.set(ch, fn),
    removeHandler: (ch: string) => handlers.delete(ch),
  },
  app: { getPath: (name: string) => getPath(name) },
}));

const deleteSdNow = jest.fn();
jest.mock('../../../storage/sd-pending-deletion-service', () => {
  const actual = jest.requireActual('../../../storage/sd-pending-deletion-service');
  return { ...actual, deleteSdNow: (...args: unknown[]) => deleteSdNow(...args) };
});

const resolveBackupFolderName = jest.fn();
jest.mock('@notecove/shared', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@notecove/shared');
  return {
    ...actual,
    resolveBackupFolderName: (...args: unknown[]) => resolveBackupFolderName(...args),
  };
});

const resolveDefaultBackupParent = jest.fn();
jest.mock('../../../storage/sd-backup-destination', () => ({
  resolveDefaultBackupParent: (...args: unknown[]) => resolveDefaultBackupParent(...args),
}));

import {
  registerPendingSdDeletionHandlers,
  unregisterPendingSdDeletionHandlers,
} from '../../handlers/pending-sd-deletion-handlers';
import { SdNotCaughtUpError } from '../../../storage/sd-pending-deletion-service';
import * as nodePath from 'path';

/** Converts a POSIX-style literal to the host path format (a no-op on macOS/Linux). */
const nativePath = (p: string): string => nodePath.normalize(p);

describe('pending SD deletion handlers', () => {
  const listAll = jest.fn();
  const remove = jest.fn();
  const findBySdId = jest.fn();
  const getSyncStatus = jest.fn();
  const ctx = {
    database: {
      getPendingSdDeletionsRepository: () => ({ listAll, remove, findBySdId }),
    },
    getSyncStatus,
  } as never;
  const event = {} as never;

  beforeEach(() => {
    handlers.clear();
    jest.clearAllMocks();
    findBySdId.mockResolvedValue({
      sdId: 'old',
      path: '/old/path',
      name: 'Work',
      wasEncrypted: false,
      newSdId: 'new',
      recordedAt: 1,
    });
    resolveBackupFolderName.mockResolvedValue('path-backup-old');
    registerPendingSdDeletionHandlers(ctx);
  });

  it('registers and unregisters all channels', () => {
    expect([...handlers.keys()].sort()).toEqual([
      'sd:deletePendingSdNow',
      'sd:dismissPendingDeletion',
      'sd:getDefaultBackupLocation',
      'sd:listPendingDeletions',
    ]);
    unregisterPendingSdDeletionHandlers();
    expect(handlers.size).toBe(0);
  });

  describe('sd:listPendingDeletions', () => {
    it('returns all pending deletions from the repository', async () => {
      const rows = [
        { sdId: 'a', path: '/a', name: 'A', wasEncrypted: false, newSdId: 'b', recordedAt: 1 },
      ];
      listAll.mockResolvedValue(rows);
      expect(await handlers.get('sd:listPendingDeletions')!(event)).toEqual(rows);
    });
  });

  describe('sd:getDefaultBackupLocation', () => {
    it('resolves Downloads-else-Documents via the app paths', async () => {
      resolveDefaultBackupParent.mockResolvedValue('/mock/downloads');
      const result = await handlers.get('sd:getDefaultBackupLocation')!(event);
      expect(result).toBe('/mock/downloads');
      expect(resolveDefaultBackupParent).toHaveBeenCalledWith('/mock/downloads', '/mock/documents');
    });
  });

  describe('sd:deletePendingSdNow', () => {
    it('computes a non-colliding backup subfolder under the picked parent and forwards to deleteSdNow', async () => {
      deleteSdNow.mockResolvedValue({ status: 'deleted' });
      const res = await handlers.get('sd:deletePendingSdNow')!(event, {
        sdId: 'old',
        backupDestination: '/dest/parent',
      });
      expect(res).toEqual({ status: 'deleted' });
      expect(resolveBackupFolderName).toHaveBeenCalledWith('/dest/parent', 'path', 'old');
      expect(deleteSdNow).toHaveBeenCalledWith(
        expect.objectContaining({ repo: expect.anything(), getSyncStatus }),
        'old',
        nativePath('/dest/parent/path-backup-old'),
        {
          sdId: 'old',
          path: '/old/path',
          name: 'Work',
          wasEncrypted: false,
          newSdId: 'new',
          recordedAt: 1,
        }
      );
    });

    it('rejects when backupDestination is missing', async () => {
      await expect(
        handlers.get('sd:deletePendingSdNow')!(event, { sdId: 'old', backupDestination: '' })
      ).rejects.toThrow(/backup destination/i);
      expect(deleteSdNow).not.toHaveBeenCalled();
    });

    it('rejects when backupDestination is not a string', async () => {
      await expect(
        handlers.get('sd:deletePendingSdNow')!(event, { sdId: 'old', backupDestination: 42 })
      ).rejects.toThrow(/backup destination/i);
      expect(deleteSdNow).not.toHaveBeenCalled();
    });

    it('rejects when there is no pending deletion recorded for the SD', async () => {
      findBySdId.mockResolvedValue(null);
      await expect(
        handlers.get('sd:deletePendingSdNow')!(event, {
          sdId: 'missing',
          backupDestination: '/dest/parent',
        })
      ).rejects.toThrow(/no pending deletion/i);
      expect(resolveBackupFolderName).not.toHaveBeenCalled();
      expect(deleteSdNow).not.toHaveBeenCalled();
    });

    it('propagates a not-caught-up refusal', async () => {
      deleteSdNow.mockRejectedValue(new SdNotCaughtUpError('old'));
      await expect(
        handlers.get('sd:deletePendingSdNow')!(event, {
          sdId: 'old',
          backupDestination: '/dest/parent',
        })
      ).rejects.toThrow(SdNotCaughtUpError);
    });
  });

  describe('sd:dismissPendingDeletion', () => {
    it('removes the pending record without touching disk', async () => {
      await handlers.get('sd:dismissPendingDeletion')!(event, 'old');
      expect(remove).toHaveBeenCalledWith('old');
    });
  });
});
