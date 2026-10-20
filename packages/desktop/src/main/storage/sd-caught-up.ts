/**
 * Gate for the "delete now" / pending-deletion cleanup flow: a storage directory is only safe to
 * delete once the local profile's view of it is fully caught up with activity-log sync.
 *
 * Reuses the same per-SD pending-sync count already exposed to the UI's sync status indicator
 * (HandlerContext.getSyncStatus). Fails closed (not caught up) whenever that status is
 * unavailable or doesn't report the SD, since a destructive delete should never proceed on an
 * unknown sync state.
 *
 * A pendingCount of 0 alone is not sufficient: a freshly set-up SD also reports 0 pending
 * syncs the instant its watcher is registered, before the first catch-up pass against other
 * instances has actually run (that pass happens in the background and isn't awaited before
 * setup returns). initialSyncComplete distinguishes "genuinely caught up" from "not checked
 * yet", so both must hold before this reports true.
 */

import type { SyncStatus } from '../ipc/types';

export function isSdCaughtUp(getSyncStatus: (() => SyncStatus) | undefined, sdId: string): boolean {
  if (!getSyncStatus) return false;
  const entry = getSyncStatus().perSd.find((s) => s.sdId === sdId);
  if (!entry) return false;
  return entry.initialSyncComplete && entry.pendingCount === 0;
}
