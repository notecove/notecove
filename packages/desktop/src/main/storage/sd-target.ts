/**
 * Helpers for preparing and cleaning the directory a new storage space is created in.
 */

import { mkdir, readdir, rm } from 'fs/promises';
import { resolve, sep } from 'path';

/**
 * Validates the target and creates it if missing. Returns true when we created it.
 * `sourcePath` (when converting an existing SD) must be neither inside nor around the target.
 */
export async function prepareSdTarget(
  sourcePath: string | null,
  targetPath: string
): Promise<boolean> {
  const t = resolve(targetPath);
  if (sourcePath) {
    const s = resolve(sourcePath);
    if (t === s || t.startsWith(s + sep)) {
      throw new Error('The new location cannot be inside the storage directory being converted');
    }
    if (s.startsWith(t + sep)) {
      throw new Error('The new location cannot contain the storage directory being converted');
    }
  }
  let entries: string[] | null;
  try {
    entries = await readdir(t);
  } catch {
    entries = null;
  }
  if (entries && entries.length > 0) {
    throw new Error('The new location is not empty');
  }
  if (entries) return false;
  await mkdir(t, { recursive: true });
  return true;
}

/** Undo prepareSdTarget: remove what we created, or just empty a directory that pre-existed. */
export async function cleanSdTarget(targetPath: string, created: boolean): Promise<void> {
  try {
    if (created) {
      await rm(targetPath, { recursive: true, force: true });
      return;
    }
    for (const name of await readdir(targetPath)) {
      await rm(resolve(targetPath, name), { recursive: true, force: true });
    }
  } catch {
    // best effort
  }
}
