/**
 * Startup check for a storage directory (GH #42): is its folder still there, and was it
 * migrated to an encrypted copy? Read-only: never creates or writes anything.
 */

import { basename, dirname } from 'path';
import type { FileSystemAdapter } from '@notecove/shared';
import { readMigratedTo } from '@shared/crypto/sd-transcoder';
import { inspectSdPath } from './storage/sd-inspect';

export type SdPathStatus = 'ok' | 'missing' | 'frozen';

/** `missing`: the path does not exist at all. `frozen`: it carries a MIGRATED_TO marker. */
export async function checkSdPath(fs: FileSystemAdapter, path: string): Promise<SdPathStatus> {
  if (!(await fs.exists(path))) return 'missing';
  return (await readMigratedTo(fs, path)) ? 'frozen' : 'ok';
}

/**
 * The encrypted copy of an SD, as the conversion names it: `<name> (encrypted)` in the same
 * parent folder. Only returned if that folder really is an encrypted storage directory.
 */
export async function findEncryptedSibling(
  fs: FileSystemAdapter,
  path: string
): Promise<string | null> {
  const candidate = fs.joinPath(dirname(path), `${basename(path)} (encrypted)`);
  const info = await inspectSdPath(fs, candidate);
  return info.isSd && info.encrypted ? candidate : null;
}
