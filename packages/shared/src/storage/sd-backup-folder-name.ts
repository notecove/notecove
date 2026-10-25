// Namespace import, not named — see no-named-node-io-imports.test.ts for why.
import * as fsp from 'fs/promises';
// nodePath, not `path` — a `path` identifier is already used as a parameter name below.
import * as nodePath from 'path';

async function pathExists(path: string): Promise<boolean> {
  try {
    await fsp.stat(path);
    return true;
  } catch {
    return false;
  }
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
  if (!(await pathExists(nodePath.join(destParent, base)))) return base;

  for (let suffix = 2; ; suffix++) {
    const candidate = `${base}-${suffix}`;
    if (!(await pathExists(nodePath.join(destParent, candidate)))) return candidate;
  }
}
