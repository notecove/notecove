/**
 * Tracks the throwaway storage directory created when the user takes the "Use the Encrypted
 * Copy" startup shortcut (GH #42), so it can be removed once the real encrypted copy is
 * attached instead of lingering as an empty storage space forever.
 */

export interface ScratchSd {
  sdId: string;
  path: string;
}

let pending: ScratchSd | null = null;

export function setPendingScratchSd(scratch: ScratchSd | null): void {
  pending = scratch;
}

export interface ScratchCleanupDeps {
  countProjects(sdId: string): Promise<number>;
  countNotes(sdId: string): Promise<number>;
  removeFromProfile(sdId: string): Promise<void>;
  deleteFolder(path: string): Promise<void>;
}

/** Call after any encrypted SD attach succeeds. Removes the pending scratch SD if it is still
 * empty, and clears the pending marker either way so cleanup is only attempted once. */
export async function cleanupScratchSdIfPending(deps: ScratchCleanupDeps): Promise<void> {
  const scratch = pending;
  if (!scratch) return;
  pending = null;

  const [projects, notes] = await Promise.all([
    deps.countProjects(scratch.sdId),
    deps.countNotes(scratch.sdId),
  ]);
  if (projects > 0 || notes > 0) return;

  await deps.removeFromProfile(scratch.sdId);
  await deps.deleteFolder(scratch.path);
}
