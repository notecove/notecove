/**
 * Builds SdOperations from a HandlerContext. Used by the IPC handlers and the CLI server so both
 * front ends drive exactly the same code.
 */

import type { HandlerContext } from './types';
import { removeStorageDirFromProfile } from './sd-removal';
import { SdOperations } from '../../storage/sd-operations';
import { getSdFileSystem, getSdKeyRegistry } from '../../storage/sd-file-system';
import { getSdMigrationMonitor } from '../../sd-migration-monitor';

export function createSdOperations(ctx: HandlerContext): SdOperations {
  if (!ctx.sdKeyService) throw new Error('Encryption is not available');
  return new SdOperations({
    keyService: ctx.sdKeyService,
    db: ctx.database,
    fs: getSdFileSystem(),
    registry: getSdKeyRegistry(),
    addSd: async (id, path) => {
      await ctx.onStorageDirCreated?.(id, path);
    },
    removeSd: (id) => removeStorageDirFromProfile(ctx, id),
    afterUnfreeze: async () => {
      await getSdMigrationMonitor()?.checkOnce();
    },
  });
}
