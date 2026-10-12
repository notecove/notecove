/**
 * Looking at a folder to see whether it is a (possibly encrypted) storage directory.
 */

import type { FileSystemAdapter } from '@notecove/shared';
import { ENCRYPTED_SD_VERSION } from '@shared/storage/versioning/types';

export interface SdPathInfo {
  /** The folder holds a storage directory (has an SD_ID) */
  isSd: boolean;
  encrypted: boolean;
  sdId: string | null;
  /** keys/KEYINFO is present (false while keys are still syncing) */
  keysPresent: boolean;
  /** SD_VERSION is empty or garbled: a write still in flight, so `encrypted` is unknown */
  versionPending: boolean;
}

const ENCRYPTED_ATTACH_HINT =
  'This storage directory is encrypted. Add it with its passphrase or recovery key.';

export class EncryptedSdAttachError extends Error {
  readonly code = 'encrypted';
  constructor() {
    super(ENCRYPTED_ATTACH_HINT);
    this.name = 'EncryptedSdAttachError';
  }
}

/** What is at `path`: is it a storage directory, and is it encrypted. Never throws. */
export async function inspectSdPath(fs: FileSystemAdapter, path: string): Promise<SdPathInfo> {
  const text = async (...parts: string[]): Promise<string | null> => {
    try {
      // eslint-disable-next-line no-restricted-syntax -- SD_ID/SD_VERSION/KEYINFO are plaintext by design (allowlisted)
      return new TextDecoder().decode(await fs.readFile(fs.joinPath(path, ...parts))).trim();
    } catch {
      return null;
    }
  };
  const sdId = (await text('SD_ID')) || null;
  const versionText = await text('SD_VERSION');
  const version = Number(versionText);
  const versionPending = versionText !== null && (versionText === '' || Number.isNaN(version));
  const keysPresent = (await text('keys', 'KEYINFO')) !== null;
  return {
    isSd: sdId !== null,
    encrypted: sdId !== null && version >= ENCRYPTED_SD_VERSION,
    sdId,
    keysPresent,
    versionPending,
  };
}

/** Plain "add existing storage directory" paths call this: encrypted ones need a secret. */
export async function assertNotEncryptedSd(fs: FileSystemAdapter, path: string): Promise<void> {
  if ((await inspectSdPath(fs, path)).encrypted) throw new EncryptedSdAttachError();
}
