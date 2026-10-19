/**
 * Decide what to do with storage directories that are missing or were migrated (GH #42).
 *
 * Pure orchestration: the filesystem checks, the question to the user and the profile removal
 * are injected. One broken SD never stops the others from loading.
 */

import type { SdPathStatus } from './sd-startup-check';

export type SdProblemChoice = 'use-encrypted' | 'remove' | 'skip';

export interface SdProblemInfo<T> {
  sd: T;
  kind: Exclude<SdPathStatus, 'ok'>;
  /** Path of the `<name> (encrypted)` copy next to the SD, if there is a valid one */
  encryptedSibling: string | null;
}

export interface SdProblemDeps<T extends { id: string; path: string }> {
  check(sd: T): Promise<SdPathStatus>;
  findSibling(sd: T): Promise<string | null>;
  prompt(info: SdProblemInfo<T>): Promise<SdProblemChoice> | SdProblemChoice;
  /** Drop the SD from the profile (database record only) */
  removeFromProfile(sdId: string): Promise<void>;
}

export interface SdProblemResult<T> {
  /** SDs to load: the healthy ones plus frozen ones the user chose to keep read-only */
  usable: T[];
  /** Subset of `usable` that carry MIGRATED_TO and must not be written to */
  frozen: Set<string>;
  /** Left out of this session; still in the profile */
  skipped: Set<string>;
  /** Removed from the profile */
  removed: Set<string>;
  /** Encrypted copies the user wants to add in place of the removed SD */
  attach: { from: T; path: string }[];
}

export async function resolveSdProblems<T extends { id: string; path: string }>(
  deps: SdProblemDeps<T>,
  sds: T[]
): Promise<SdProblemResult<T>> {
  const result: SdProblemResult<T> = {
    usable: [],
    frozen: new Set(),
    skipped: new Set(),
    removed: new Set(),
    attach: [],
  };

  for (const sd of sds) {
    let status: SdPathStatus;
    try {
      status = await deps.check(sd);
    } catch (err) {
      console.error(`[SdProblems] Could not check ${sd.path}:`, err);
      result.skipped.add(sd.id);
      continue;
    }
    if (status === 'ok') {
      result.usable.push(sd);
      continue;
    }

    const encryptedSibling = await deps.findSibling(sd).catch(() => null);
    let choice: SdProblemChoice;
    try {
      choice = await deps.prompt({ sd, kind: status, encryptedSibling });
    } catch (err) {
      console.error(`[SdProblems] Prompt failed for ${sd.path}:`, err);
      choice = 'skip';
    }
    if (choice === 'use-encrypted' && !encryptedSibling) choice = 'skip';

    if (choice === 'remove' || choice === 'use-encrypted') {
      try {
        await deps.removeFromProfile(sd.id);
      } catch (err) {
        console.error(`[SdProblems] Could not remove ${sd.id} from the profile:`, err);
        result.skipped.add(sd.id);
        continue;
      }
      result.removed.add(sd.id);
      if (choice === 'use-encrypted' && encryptedSibling) {
        result.attach.push({ from: sd, path: encryptedSibling });
      }
    } else if (status === 'frozen') {
      result.usable.push(sd);
      result.frozen.add(sd.id);
    } else {
      result.skipped.add(sd.id);
    }
  }
  return result;
}
