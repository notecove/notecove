import {
  deleteSdNow,
  PendingDeletionNotFoundError,
  SdNotCaughtUpError,
} from '../sd-pending-deletion-service';
import type { PendingSdDeletion } from '../../database/pending-sd-deletions-repository';
import type { SyncStatus } from '../../ipc/types';

const entry: PendingSdDeletion = {
  sdId: 'old-sd',
  path: '/old/path',
  name: 'Work',
  wasEncrypted: false,
  newSdId: 'new-sd',
  recordedAt: 1,
};

const statusWith = (perSd: SyncStatus['perSd']): SyncStatus => ({
  pendingCount: perSd.reduce((sum, s) => sum + s.pendingCount, 0),
  perSd,
  isSyncing: perSd.some((s) => s.pendingCount > 0),
});

describe('deleteSdNow', () => {
  function makeDeps(
    overrides: {
      entry?: PendingSdDeletion | null;
      pendingCount?: number;
      pathExists?: boolean;
    } = {}
  ) {
    const findBySdId = jest.fn().mockResolvedValue('entry' in overrides ? overrides.entry : entry);
    const remove = jest.fn().mockResolvedValue(undefined);
    const backupAndDelete = jest.fn().mockResolvedValue(undefined);
    const pathExists = jest.fn().mockResolvedValue(overrides.pathExists ?? true);
    const getSyncStatus = () =>
      statusWith([
        {
          sdId: 'new-sd',
          sdName: 'Work',
          pendingCount: overrides.pendingCount ?? 0,
          pendingNoteIds: [],
          initialSyncComplete: true,
        },
      ]);
    return {
      deps: { repo: { findBySdId, remove }, getSyncStatus, backupAndDelete, pathExists },
      findBySdId,
      remove,
      backupAndDelete,
      pathExists,
    };
  }

  it('backs up and removes the pending record when the new SD is caught up', async () => {
    const { deps, backupAndDelete, remove } = makeDeps({ pendingCount: 0 });
    const result = await deleteSdNow(deps, 'old-sd', '/dest/path');
    expect(result).toEqual({ status: 'deleted' });
    expect(backupAndDelete).toHaveBeenCalledWith('/old/path', '/dest/path');
    expect(remove).toHaveBeenCalledWith('old-sd');
  });

  it('reports "already-gone" without backing up or clearing the record when the old path is missing', async () => {
    const { deps, backupAndDelete, remove } = makeDeps({ pendingCount: 0, pathExists: false });
    const result = await deleteSdNow(deps, 'old-sd', '/dest/path');
    expect(result).toEqual({ status: 'already-gone' });
    expect(backupAndDelete).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('refuses to delete when the new SD is not caught up, without touching disk', async () => {
    const { deps, backupAndDelete, remove } = makeDeps({ pendingCount: 2 });
    await expect(deleteSdNow(deps, 'old-sd', '/dest/path')).rejects.toThrow(SdNotCaughtUpError);
    expect(backupAndDelete).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('uses a prefetched entry instead of calling repo.findBySdId again when one is passed', async () => {
    const { deps, findBySdId, backupAndDelete, remove } = makeDeps({ pendingCount: 0 });
    const result = await deleteSdNow(deps, 'old-sd', '/dest/path', entry);
    expect(result).toEqual({ status: 'deleted' });
    expect(findBySdId).not.toHaveBeenCalled();
    expect(backupAndDelete).toHaveBeenCalledWith('/old/path', '/dest/path');
    expect(remove).toHaveBeenCalledWith('old-sd');
  });

  it('throws when a prefetched entry of null is passed, without calling repo.findBySdId', async () => {
    const { deps, findBySdId, backupAndDelete, remove } = makeDeps();
    await expect(deleteSdNow(deps, 'old-sd', '/dest/path', null)).rejects.toThrow(
      PendingDeletionNotFoundError
    );
    expect(findBySdId).not.toHaveBeenCalled();
    expect(backupAndDelete).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('throws when there is no pending-deletion record for the given SD', async () => {
    const { deps, backupAndDelete, remove } = makeDeps({ entry: null });
    await expect(deleteSdNow(deps, 'old-sd', '/dest/path')).rejects.toThrow(
      PendingDeletionNotFoundError
    );
    expect(backupAndDelete).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
});
