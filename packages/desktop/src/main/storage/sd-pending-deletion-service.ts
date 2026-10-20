/**
 * Orchestrates the "delete now" cleanup action for a pending SD deletion: gates on the new SD
 * being caught up, then backs up and removes the old SD's directory, and finally clears the
 * pending-deletion record. IPC handlers are thin wrappers over this function.
 */

import { stat } from 'fs/promises';
import type {
  PendingSdDeletion,
  PendingSdDeletionsRepository,
} from '../database/pending-sd-deletions-repository';
import type { SyncStatus } from '../ipc/types';
import { backupAndDeleteSd } from './sd-backup-and-delete';
import { isSdCaughtUp } from './sd-caught-up';

async function defaultPathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export class PendingDeletionNotFoundError extends Error {
  constructor(readonly sdId: string) {
    super(`No pending deletion is recorded for storage directory ${sdId}`);
    this.name = 'PendingDeletionNotFoundError';
  }
}

export class SdNotCaughtUpError extends Error {
  constructor(readonly sdId: string) {
    super(`Storage directory ${sdId} is not yet caught up; refusing to delete its old copy`);
    this.name = 'SdNotCaughtUpError';
  }
}

export interface DeleteSdNowDeps {
  repo: Pick<PendingSdDeletionsRepository, 'findBySdId' | 'remove'>;
  getSyncStatus?: () => SyncStatus;
  backupAndDelete?: (src: string, dest: string) => Promise<void>;
  pathExists?: (path: string) => Promise<boolean>;
}

export type DeleteSdNowResult = { status: 'deleted' } | { status: 'already-gone' };

export async function deleteSdNow(
  deps: DeleteSdNowDeps,
  sdId: string,
  destPath: string,
  // Callers that already looked up the pending-deletion record (e.g. to resolve a backup
  // folder name before calling in) can pass it here to avoid a redundant repo round-trip.
  prefetchedEntry?: PendingSdDeletion | null
): Promise<DeleteSdNowResult> {
  const entry = prefetchedEntry !== undefined ? prefetchedEntry : await deps.repo.findBySdId(sdId);
  if (!entry) throw new PendingDeletionNotFoundError(sdId);
  if (!isSdCaughtUp(deps.getSyncStatus, entry.newSdId)) {
    throw new SdNotCaughtUpError(sdId);
  }

  const pathExists = deps.pathExists ?? defaultPathExists;
  if (!(await pathExists(entry.path))) {
    return { status: 'already-gone' };
  }

  const backup = deps.backupAndDelete ?? backupAndDeleteSd;
  await backup(entry.path, destPath);
  await deps.repo.remove(sdId);
  return { status: 'deleted' };
}
