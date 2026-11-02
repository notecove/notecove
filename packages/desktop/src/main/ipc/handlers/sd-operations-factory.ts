/**
 * Builds SdOperations from a HandlerContext. Used by the IPC handlers and the CLI server so both
 * front ends drive exactly the same code.
 */

import type { HandlerContext } from './types';
import { removeStorageDirFromProfile } from './sd-removal';
import { SdOperations } from '../../storage/sd-operations';
import { SdLockOperations } from '../../storage/sd-lock-operations';
import { SdEncryptionOperations } from '../../storage/sd-encryption-operations';
import { getSdFileSystem, getSdKeyRegistry } from '../../storage/sd-file-system';
import { getSdMigrationMonitor } from '../../sd-migration-monitor';
import type { SqliteDatabase } from '../../database';

/**
 * keyService is absent in headless mode (encryption isn't wired up there yet). Operations that
 * don't touch encryption (inspectPath, unfreeze) must still work; createEncrypted/attachEncrypted/
 * encrypt/decrypt each check for it themselves and throw "Encryption is not available".
 */
export function createSdOperations(ctx: HandlerContext): SdOperations {
  return new SdOperations({
    keyService: ctx.sdKeyService,
    db: ctx.database,
    fs: getSdFileSystem(),
    registry: getSdKeyRegistry(),
    addSd: async (id, path) => {
      await ctx.onStorageDirCreated?.(id, path);
    },
    removeSd: (id) => removeStorageDirFromProfile(ctx, id),
    recordPendingDeletion: (entry) =>
      (ctx.database as SqliteDatabase).getPendingSdDeletionsRepository().record({
        ...entry,
        recordedAt: Date.now(),
      }),
    afterUnfreeze: async () => {
      await getSdMigrationMonitor()?.checkOnce();
    },
  });
}

export function createSdLockOperations(ctx: HandlerContext): SdLockOperations {
  if (!ctx.sdKeyService || !ctx.sdLifecycle) throw new Error('Encryption is not available');
  return new SdLockOperations({
    lifecycle: ctx.sdLifecycle,
    keyService: ctx.sdKeyService,
    db: ctx.database,
  });
}

export function createSdEncryptionOperations(ctx: HandlerContext): SdEncryptionOperations {
  if (!ctx.sdKeyService || !ctx.sdLifecycle) throw new Error('Encryption is not available');
  return new SdEncryptionOperations({
    keyService: ctx.sdKeyService,
    lifecycle: ctx.sdLifecycle,
    db: ctx.database,
  });
}
