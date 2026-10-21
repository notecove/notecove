import { cp, readdir, readlink, rm, stat } from 'fs/promises';
import { join } from 'path';

/**
 * `source-missing`: the directory to back up no longer exists on disk.
 * `destination-exists`: the chosen backup path already exists; never merge/overwrite.
 * `copy-failed`: the filesystem copy itself failed partway (e.g. disk full, permission error).
 * `verification-failed`: the copy completed but a file's size differs from the source.
 */
export class SdBackupDeleteError extends Error {
  constructor(
    readonly kind: 'source-missing' | 'destination-exists' | 'copy-failed' | 'verification-failed',
    message: string
  ) {
    super(message);
    this.name = 'SdBackupDeleteError';
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** Best-effort cleanup of a partial/failed backup; never lets a cleanup error mask the original. */
async function removeQuietly(path: string): Promise<void> {
  try {
    await rm(path, { recursive: true, force: true });
  } catch {
    // e.g. ENOTDIR when `path`'s parent turned out not to be a directory at all - `force` only
    // swallows "doesn't exist", not that. Either way there is nothing more we can clean up.
  }
}

/** Finds the first file whose byte size differs between src and dest, or null if all match. */
async function findSizeMismatch(src: string, dest: string, relPath = ''): Promise<string | null> {
  const srcDir = join(src, relPath);
  for (const entry of await readdir(srcDir, { withFileTypes: true })) {
    const entryRel = join(relPath, entry.name);
    if (entry.isDirectory()) {
      const nested = await findSizeMismatch(src, dest, entryRel);
      if (nested) return nested;
    } else if (entry.isFile()) {
      const srcSize = (await stat(join(src, entryRel))).size;
      const destStat = await stat(join(dest, entryRel)).catch(() => null);
      if (!destStat || destStat.size !== srcSize) return entryRel;
    } else if (entry.isSymbolicLink()) {
      // cp() copies symlinks as symlinks rather than following them; a size check wouldn't
      // mean anything here, so compare link targets instead.
      const [srcTarget, destTarget] = await Promise.all([
        readlink(join(src, entryRel)).catch(() => null),
        readlink(join(dest, entryRel)).catch(() => null),
      ]);
      if (srcTarget === null || destTarget === null || srcTarget !== destTarget) return entryRel;
    }
  }
  return null;
}

/**
 * Backs up an old SD directory to `dest` and, only once the backup is verified intact, deletes
 * the original at `src`. This is a whole-directory, byte-for-byte filesystem operation performed
 * BELOW the getSdFileSystem() encrypting adapter layer — directory contents (including keys/ and
 * ciphertext) are copied as opaque bytes, never decrypted/re-encrypted. This mirrors the existing
 * removeSd()/profile-deregistration code's treatment of SD directories as whole units, not content
 * I/O, so it is a deliberate exception to the "no raw adapters" lint rule (which targets content
 * reads/writes).
 *
 * Never deletes `src` without a verified backup at `dest`.
 */
export async function backupAndDeleteSd(src: string, dest: string): Promise<void> {
  if (!(await pathExists(src))) {
    throw new SdBackupDeleteError('source-missing', `Source directory does not exist: ${src}`);
  }
  if (await pathExists(dest)) {
    throw new SdBackupDeleteError(
      'destination-exists',
      `Backup destination already exists, refusing to merge/overwrite: ${dest}`
    );
  }

  try {
    // verbatimSymlinks: true is essential here, not just stylistic: without it, Node rewrites
    // relative symlink targets to absolute paths resolved against src — which then dangle the
    // moment src is deleted below, silently corrupting the backup.
    await cp(src, dest, { recursive: true, verbatimSymlinks: true });
  } catch (err) {
    await removeQuietly(dest);
    throw new SdBackupDeleteError(
      'copy-failed',
      `Failed to copy ${src} to ${dest}: ${(err as Error).message}`
    );
  }

  const mismatch = await findSizeMismatch(src, dest);
  if (mismatch !== null) {
    await removeQuietly(dest);
    throw new SdBackupDeleteError(
      'verification-failed',
      `Backup verification failed for "${mismatch}": size differs between source and backup`
    );
  }

  await rm(src, { recursive: true, force: true });
}
