import { stat } from 'fs/promises';
import { join } from 'path';

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Picks the folder to pre-fill as the default location in the native folder picker when
 * offering to back up an old SD: the user's Downloads folder if it exists, else Documents.
 */
export async function resolveDefaultBackupParent(
  downloadsPath: string,
  documentsPath: string
): Promise<string> {
  if (await pathExists(downloadsPath)) return downloadsPath;
  return documentsPath;
}

/**
 * Computes a non-colliding backup folder name for an old SD directory at the chosen
 * destination parent: `{oldSdDirName}-backup-{sdId}`, with a further-disambiguating numeric
 * suffix if that exact name already exists there. Never merges/overwrites an existing folder.
 */
export async function resolveBackupFolderName(
  destParent: string,
  oldSdDirName: string,
  sdId: string
): Promise<string> {
  const base = `${oldSdDirName}-backup-${sdId}`;
  if (!(await pathExists(join(destParent, base)))) return base;

  for (let suffix = 2; ; suffix++) {
    const candidate = `${base}-${suffix}`;
    if (!(await pathExists(join(destParent, candidate)))) return candidate;
  }
}
