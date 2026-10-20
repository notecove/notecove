import { isSdCaughtUp } from '../sd-caught-up';
import type { SyncStatus } from '../../ipc/types';

const statusWith = (perSd: SyncStatus['perSd']): SyncStatus => ({
  pendingCount: perSd.reduce((sum, s) => sum + s.pendingCount, 0),
  perSd,
  isSyncing: perSd.some((s) => s.pendingCount > 0),
});

describe('isSdCaughtUp', () => {
  it('is caught up when the SD has zero pending syncs and the initial sync pass has completed', () => {
    const getSyncStatus = () =>
      statusWith([
        {
          sdId: 'sd-1',
          sdName: 'Work',
          pendingCount: 0,
          pendingNoteIds: [],
          initialSyncComplete: true,
        },
      ]);
    expect(isSdCaughtUp(getSyncStatus, 'sd-1')).toBe(true);
  });

  it('is not caught up when the SD has pending syncs', () => {
    const getSyncStatus = () =>
      statusWith([
        {
          sdId: 'sd-1',
          sdName: 'Work',
          pendingCount: 3,
          pendingNoteIds: ['n1', 'n2', 'n3'],
          initialSyncComplete: true,
        },
      ]);
    expect(isSdCaughtUp(getSyncStatus, 'sd-1')).toBe(false);
  });

  it('is not caught up when pendingCount is 0 but the initial sync pass has not completed yet', () => {
    // A freshly set-up SD reports 0 pending syncs the instant its watcher is registered,
    // before the first catch-up pass against other instances has actually run. pendingCount
    // alone must not be read as "caught up" during that window.
    const getSyncStatus = () =>
      statusWith([
        {
          sdId: 'sd-1',
          sdName: 'Work',
          pendingCount: 0,
          pendingNoteIds: [],
          initialSyncComplete: false,
        },
      ]);
    expect(isSdCaughtUp(getSyncStatus, 'sd-1')).toBe(false);
  });

  it('fails closed (not caught up) when the SD is not reported at all', () => {
    const getSyncStatus = () => statusWith([]);
    expect(isSdCaughtUp(getSyncStatus, 'sd-1')).toBe(false);
  });

  it('fails closed (not caught up) when sync status reporting is unavailable', () => {
    expect(isSdCaughtUp(undefined, 'sd-1')).toBe(false);
  });
});
