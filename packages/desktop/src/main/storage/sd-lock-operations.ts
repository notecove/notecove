/**
 * Lock / unlock of encrypted storage directories, independent of any UI. The IPC handlers and the
 * cli-server both drive this, so a headless client can do everything the sidebar can.
 */

import type { SdLifecycle } from '../sd-lifecycle';
import type { SdKeyService, SdUnlockInput, UnlockOptions, UnlockOutcome } from './sd-key-service';
import type { UnlockMode } from './sd-key-service';

export interface SdLockInfo {
  sdId: string;
  name: string;
  locked: boolean;
  /** How this device unlocks the SD; null when there is no cached key (passphrase needed) */
  mode: UnlockMode | null;
}

/** `not-found`: no such storage directory. `invalid`: it is not encrypted. */
export class SdLockError extends Error {
  constructor(
    readonly kind: 'not-found' | 'invalid',
    message: string
  ) {
    super(message);
    this.name = 'SdLockError';
  }
}

export interface SdLockDeps {
  lifecycle: Pick<SdLifecycle, 'isLocked' | 'unlock' | 'lock'>;
  keyService: Pick<SdKeyService, 'status'>;
  db: {
    getAllStorageDirs(): Promise<{ id: string; name: string; path: string; encrypted?: boolean }[]>;
  };
}

export class SdLockOperations {
  constructor(private readonly deps: SdLockDeps) {}

  /** Every encrypted storage directory with its lock state */
  async list(): Promise<SdLockInfo[]> {
    const all = await this.deps.db.getAllStorageDirs();
    const out: SdLockInfo[] = [];
    for (const sd of all) {
      if (!sd.encrypted) continue;
      const status = await this.deps.keyService.status({ id: sd.id, path: sd.path });
      out.push({
        sdId: sd.id,
        name: sd.name,
        locked: this.deps.lifecycle.isLocked(sd.id),
        mode: status.mode,
      });
    }
    return out;
  }

  async unlock(sdId: string, input: SdUnlockInput, opts?: UnlockOptions): Promise<UnlockOutcome> {
    const ref = await this.encryptedRef(sdId);
    return this.deps.lifecycle.unlock(ref, input, opts);
  }

  async lock(sdId: string): Promise<{ status: 'locked' } | { status: 'not-lockable' }> {
    return this.deps.lifecycle.lock(await this.encryptedRef(sdId));
  }

  private async encryptedRef(sdId: string): Promise<{ id: string; path: string }> {
    return (await resolveEncryptedSd(this.deps.db, sdId)).ref;
  }
}

/** Look up an encrypted storage directory; throws SdLockError when unknown or not encrypted */
export async function resolveEncryptedSd(
  db: SdLockDeps['db'],
  sdId: string
): Promise<{ name: string; ref: { id: string; path: string } }> {
  const sd = (await db.getAllStorageDirs()).find((s) => s.id === sdId);
  if (!sd) throw new SdLockError('not-found', 'Storage directory not found');
  if (!sd.encrypted) throw new SdLockError('invalid', 'That storage directory is not encrypted');
  return { name: sd.name, ref: { id: sd.id, path: sd.path } };
}
