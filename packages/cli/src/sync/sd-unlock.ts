/**
 * Unlocks an encrypted SD (or passes through an unencrypted one) for direct disk access
 * by `notecove sync-agent` / `notecove link`.
 *
 * Reuses admin-cli's established pattern (`packages/admin-cli/src/lib/sd-access.ts`:
 * `isEncryptedSd`/`unlockInto`/`openSd`) rather than the Electron-bound
 * `SdKeyService`/`KeySource`, which has zero implementations and depends on the desktop
 * main process's `safeStorage` — see ADR/architecture/headless-disconnected-mode.md,
 * "Key Access for Standalone Processes". admin-cli's version is not exported across
 * package boundaries, so it is replicated here rather than imported; both are thin
 * wrappers over the same shared crypto primitives and should be kept in sync by hand.
 *
 * The derived content key is held in memory only for this process's lifetime — there is
 * no cross-restart persistence here. `sd-key-resolution.ts`'s native-keystore step is
 * what softens that gap across restarts, by resupplying the secret automatically rather
 * than persisting the derived key itself.
 */

import type { FileSystemAdapter } from '@notecove/shared';
import { NodeCryptoProvider } from '@notecove/shared/crypto/node';
import {
  SdKeyMaterial,
  keyIdToBytes,
  type UnlockSecret,
} from '@notecove/shared/crypto/sd-key-material';
import { SdKeyRegistry } from '@notecove/shared/crypto/sd-key-registry';
import { EncryptingFileSystemAdapter } from '@notecove/shared/crypto/encrypting-fs-adapter';

export class SdUnlockError extends Error {}

export interface OpenedSd {
  root: string;
  encrypted: boolean;
  /** Plaintext view of the SD: decrypting if the SD is encrypted, direct disk access otherwise. */
  fs: FileSystemAdapter;
}

/**
 * An SD is encrypted if its keys have synced down already (`keys/KEYINFO` exists) or, in
 * case they have not, if `SD_VERSION` already flags encryption (`2`) — avoids treating a
 * not-yet-synced encrypted SD as plaintext.
 */
export async function isEncryptedSd(disk: FileSystemAdapter, root: string): Promise<boolean> {
  if (await disk.exists(disk.joinPath(root, 'keys', 'KEYINFO'))) return true;
  try {
    const version = new TextDecoder().decode(
      await disk.readFile(disk.joinPath(root, 'SD_VERSION'))
    );
    return parseInt(version.trim(), 10) === 2;
  } catch {
    return false;
  }
}

/**
 * Open an SD, unlocking it first if it is encrypted. `secret` is ignored for an
 * unencrypted SD. Throws {@link SdUnlockError} if the SD is encrypted and `secret` is
 * null/wrong, or if its key material has not finished syncing down yet (retryable).
 */
export async function openSd(
  disk: FileSystemAdapter,
  root: string,
  secret: UnlockSecret | null
): Promise<OpenedSd> {
  const encrypted = await isEncryptedSd(disk, root);
  if (!encrypted) return { root, encrypted: false, fs: disk };

  if (!secret) {
    throw new SdUnlockError(
      'This storage directory is encrypted. Supply the passphrase with --passphrase-stdin ' +
        'or NOTECOVE_SD_PASSPHRASE, or the recovery key with --recovery-key-stdin.'
    );
  }

  const crypto = new NodeCryptoProvider();
  const registry = new SdKeyRegistry();
  const result = await new SdKeyMaterial(crypto, disk, root).unlock(secret);
  if (result.status === 'not-synced') {
    throw new SdUnlockError(
      `This storage directory's keys have not synced yet (${result.reason}); try again once sync has finished`
    );
  }
  if (result.status === 'wrong-secret') {
    throw new SdUnlockError('passphrase' in secret ? 'Wrong passphrase' : 'Wrong recovery key');
  }

  registry.registerUnlocked(root, keyIdToBytes(result.keyId), result.contentKey);
  result.contentKey.fill(0);

  return { root, encrypted: true, fs: new EncryptingFileSystemAdapter(disk, registry, crypto) };
}
