/**
 * Profile Database Initialization
 *
 * Creates the database and initial storage directory for a new profile.
 * This is called during profile creation, before the main app starts.
 */

import { BetterSqliteAdapter, SqliteDatabase } from './database';
import { migrateAndGetSdId } from './sd-id-migration';
import { SyncDirectoryStructure } from '@notecove/shared';
import { getSdFileSystem, getSdKeyRegistry } from './storage/sd-file-system';
import { mainLogger } from './logger';
import type { SdKeyService, SdUnlockInput, UnlockMode } from './storage/sd-key-service';
import { ENCRYPTED_SD_VERSION } from '@shared/storage/versioning/types';
import { generateCompactId } from '@notecove/shared';
import { prepareSdTarget, cleanSdTarget } from './storage/sd-target';
import { inspectSdPath } from './storage/sd-inspect';
import { keyIdFromBytes } from '@shared/crypto/sd-key-material';

interface ProfileDatabaseInitResult {
  sdId: string;
  sdUuid: string;
  /** Only when the storage directory was created encrypted; shown to the user once */
  recoveryKey?: string;
}

export interface ProfileEncryption {
  keyService: SdKeyService;
  passphrase: string;
  mode?: UnlockMode;
  localPassword?: string;
}

/** Join an existing encrypted storage directory instead of creating one */
export interface ProfileAttachEncrypted {
  keyService: SdKeyService;
  secret: Extract<SdUnlockInput, { passphrase: string } | { recoveryKey: string }>;
  mode?: UnlockMode;
  localPassword?: string;
}

/**
 * Initialize the database and create the initial storage directory for a new profile.
 *
 * @param dbPath - Path to the profile's database file
 * @param storagePath - Path to the storage directory
 * @param sdName - Display name for the storage directory (default: "Default")
 * @param encryption - Create the storage directory encrypted with this passphrase
 * @returns The created SD's id and uuid (and recovery key when encrypted)
 */
export async function initializeProfileDatabase(
  dbPath: string,
  storagePath: string,
  sdName = 'Default',
  encryption?: ProfileEncryption | ProfileAttachEncrypted
): Promise<ProfileDatabaseInitResult> {
  // Create and initialize database
  const adapter = new BetterSqliteAdapter(dbPath);
  const db = new SqliteDatabase(adapter);
  await db.initialize();

  // Set once keys exist, so a later failure can take them (and the files) back out
  let undo: (() => Promise<void>) | null = null;
  try {
    let keys: { keyId: string; recoveryKey?: string } | null = null;
    if (encryption && 'secret' in encryption) {
      keys = await attachExisting(encryption, storagePath, (u) => {
        undo = u;
      });
    } else if (encryption) {
      // Keys and identity first, so the SD_ID lookup below finds the id the keys were made for
      const fs = getSdFileSystem();
      const newId = generateCompactId();
      const created = await prepareSdTarget(null, storagePath);
      undo = async () => {
        await encryption.keyService.forget({ id: newId, path: storagePath }).catch(() => undefined);
        await cleanSdTarget(storagePath, created);
      };
      keys = await encryption.keyService.createSd(
        { id: newId, path: storagePath },
        {
          passphrase: encryption.passphrase,
          ...(encryption.mode ? { mode: encryption.mode } : {}),
          ...(encryption.localPassword ? { localPassword: encryption.localPassword } : {}),
        }
      );
      const enc = new TextEncoder();
      // eslint-disable-next-line no-restricted-syntax -- SD_VERSION/SD_ID are plaintext by design (allowlisted)
      await fs.writeFile(
        fs.joinPath(storagePath, 'SD_VERSION'),
        enc.encode(String(ENCRYPTED_SD_VERSION))
      );
      // eslint-disable-next-line no-restricted-syntax -- SD_VERSION/SD_ID are plaintext by design (allowlisted)
      await fs.writeFile(fs.joinPath(storagePath, 'SD_ID'), enc.encode(newId));
    }

    // Get or create EntityId for this storage directory
    // This ensures the same SD directory gets the same EntityId across machines
    const sdIdResult = await migrateAndGetSdId(storagePath);
    const sdUuid = sdIdResult.id;

    // Use the EntityId as the SD id (no more hardcoded 'default')
    const sdId = sdUuid;

    // Create the SD record in database
    await db.createStorageDir(sdId, sdName, storagePath);
    if (keys) await db.setStorageDirEncryption(sdId, true, keys.keyId);
    mainLogger.info(`[ProfileInit] Created SD "${sdName}" with id ${sdId} at ${storagePath}`);

    // Initialize SD directory structure
    const fsAdapter = getSdFileSystem();
    const sdConfig = { id: sdId, path: storagePath, label: sdName };
    const sdStructure = new SyncDirectoryStructure(fsAdapter, sdConfig);
    await sdStructure.initialize(keys ? { encrypted: true } : {});
    mainLogger.info(`[ProfileInit] Initialized SD directory structure at ${storagePath}`);

    return keys?.recoveryKey ? { sdId, sdUuid, recoveryKey: keys.recoveryKey } : { sdId, sdUuid };
  } catch (err) {
    await undo?.();
    throw err;
  } finally {
    // Close the database - it will be reopened when the main app starts
    await db.close();
  }
}

/** Unlock an existing encrypted SD for this profile; the folder itself is never modified. */
async function attachExisting(
  attach: ProfileAttachEncrypted,
  storagePath: string,
  setUndo: (undo: () => Promise<void>) => void
): Promise<{ keyId: string }> {
  const info = await inspectSdPath(getSdFileSystem(), storagePath);
  if (!info.isSd || !info.sdId || !info.encrypted) {
    throw new Error('That folder is not an encrypted storage directory');
  }
  if (!info.keysPresent) {
    throw new Error('The encryption keys are still syncing to this folder. Try again in a moment.');
  }
  const ref = { id: info.sdId, path: storagePath };
  setUndo(async () => {
    await attach.keyService.forget(ref).catch(() => undefined);
  });
  const outcome = await attach.keyService.unlock(ref, attach.secret, {
    ...(attach.mode ? { mode: attach.mode } : {}),
    ...(attach.localPassword ? { localPassword: attach.localPassword } : {}),
  });
  if (outcome.status === 'wrong-secret') {
    throw new Error(`Wrong ${'recoveryKey' in attach.secret ? 'recovery key' : 'passphrase'}`);
  }
  if (outcome.status === 'not-synced') {
    throw new Error('The encryption keys are still syncing to this folder. Try again in a moment.');
  }
  if (outcome.status !== 'unlocked') {
    throw new Error('A local password is required for password unlock mode');
  }
  const state = getSdKeyRegistry().resolve(storagePath)?.state;
  if (state?.kind !== 'unlocked') throw new Error('Storage directory did not unlock');
  return { keyId: keyIdFromBytes(state.keyId) };
}
