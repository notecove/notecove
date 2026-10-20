import type { FileSystemAdapter } from '@notecove/shared';
import { readMigratedTo } from '@shared/crypto/sd-transcoder';
import { inspectSdPath } from './sd-inspect';

/**
 * `not-a-storage-directory`: no SD_ID file at the path — it isn't a NoteCove SD at all.
 * `not-migrated`: has an SD_ID but no MIGRATED_TO marker — never converted, so not an orphan.
 * `still-registered`: the SD_ID is currently registered as an active SD in this profile — not
 * safe to delete.
 */
export class OrphanSdVerificationError extends Error {
  constructor(
    readonly reason: 'not-a-storage-directory' | 'not-migrated' | 'still-registered',
    message: string
  ) {
    super(message);
    this.name = 'OrphanSdVerificationError';
  }
}

export interface OrphanSdInfo {
  sdId: string;
  targetSdId: string;
  direction: 'encrypt' | 'decrypt';
}

/**
 * Verifies a folder the user pointed at via a native picker is a legitimate orphaned SD left
 * behind by a prior encrypt/decrypt conversion (GH #59's retroactive cleanup path): it has an
 * SD_ID and a MIGRATED_TO marker, and its id is not currently registered as an active SD in this
 * profile.
 */
export async function verifyOrphanSd(
  fs: FileSystemAdapter,
  isRegistered: (sdId: string) => Promise<boolean>,
  sdPath: string
): Promise<OrphanSdInfo> {
  const { sdId } = await inspectSdPath(fs, sdPath);
  if (sdId === null) {
    throw new OrphanSdVerificationError(
      'not-a-storage-directory',
      `"${sdPath}" does not look like a NoteCove storage directory (no SD_ID found).`
    );
  }

  const migratedTo = await readMigratedTo(fs, sdPath);
  if (migratedTo === null) {
    throw new OrphanSdVerificationError(
      'not-migrated',
      `"${sdPath}" was not left behind by an encryption/decryption conversion (no MIGRATED_TO marker found).`
    );
  }

  if (await isRegistered(sdId)) {
    throw new OrphanSdVerificationError(
      'still-registered',
      'This storage directory is still registered and in active use in this profile — it is not safe to clean up.'
    );
  }

  return { sdId, targetSdId: migratedTo.targetSdId, direction: migratedTo.direction };
}
