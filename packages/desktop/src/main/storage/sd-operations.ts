/**
 * UI-independent storage-space operations (create encrypted, convert, unfreeze).
 * Shared by the IPC handlers and the CLI server so a headless instance can do everything the UI can.
 */

import { join } from 'path';
import { generateCompactId } from '@notecove/shared';
import { ENCRYPTED_SD_VERSION } from '@shared/storage/versioning/types';
import {
  SdConversionService,
  type ConversionDeps,
  type ConversionResult,
  type DecryptOptions,
  type EncryptOptions,
  type EncryptResult,
} from './sd-conversion-service';
import type { UnlockMode } from './sd-key-service';
import { cleanSdTarget, prepareSdTarget } from './sd-target';

const MIGRATED_TO_FILE = 'MIGRATED_TO';

export interface SdOperationsDeps extends ConversionDeps {
  /** Runs after a frozen SD is thawed (e.g. re-check the migration monitor). */
  afterUnfreeze?: () => Promise<void>;
}

export interface CreateEncryptedOptions {
  name: string;
  /** The SD is created at `<parentPath>/<name>` (give this or `path`) */
  parentPath?: string;
  /** Exact directory for the SD (give this or `parentPath`) */
  path?: string;
  passphrase: string;
  mode?: UnlockMode;
  localPassword?: string;
}

export interface CreateEncryptedResult {
  sdId: string;
  path: string;
  recoveryKey: string;
  keyId: string;
  mode: UnlockMode;
}

export class SdOperations {
  private readonly conversion: SdConversionService;
  private readonly newId: () => string;

  constructor(private readonly deps: SdOperationsDeps) {
    this.conversion = new SdConversionService(deps);
    this.newId = deps.newId ?? generateCompactId;
  }

  encrypt(opts: EncryptOptions): Promise<EncryptResult> {
    return this.conversion.encrypt(opts);
  }

  decrypt(opts: DecryptOptions): Promise<ConversionResult> {
    return this.conversion.decrypt(opts);
  }

  async createEncrypted(opts: CreateEncryptedOptions): Promise<CreateEncryptedResult> {
    const name = opts.name.trim();
    if (!name || name.includes('/') || name.includes('\\')) {
      throw new Error('Invalid name: must be non-empty and contain no path separators');
    }
    const wanted = name.toLowerCase();
    const all = await this.deps.db.getAllStorageDirs();
    if (all.some((d) => d.name.trim().toLowerCase() === wanted)) {
      throw new Error(`A storage space named "${name}" already exists`);
    }

    if (!opts.path && !opts.parentPath) throw new Error('A location is required');
    const path = opts.path ?? join(opts.parentPath as string, name);
    const created = await prepareSdTarget(null, path);
    const sdId = this.newId();
    const ref = { id: sdId, path };
    const { keyService, fs } = this.deps;

    let keyed = false;
    let rowCreated = false;
    try {
      const keys = await keyService.createSd(ref, {
        passphrase: opts.passphrase,
        ...(opts.mode ? { mode: opts.mode } : {}),
        ...(opts.localPassword ? { localPassword: opts.localPassword } : {}),
      });
      keyed = true;
      const enc = new TextEncoder();
      // eslint-disable-next-line no-restricted-syntax -- SD_VERSION/SD_ID are plaintext by design (allowlisted)
      await fs.writeFile(fs.joinPath(path, 'SD_VERSION'), enc.encode(String(ENCRYPTED_SD_VERSION)));
      // eslint-disable-next-line no-restricted-syntax -- SD_VERSION/SD_ID are plaintext by design (allowlisted)
      await fs.writeFile(fs.joinPath(path, 'SD_ID'), enc.encode(sdId));
      await this.deps.db.createStorageDir(sdId, name, path);
      rowCreated = true;
      await this.deps.db.setStorageDirEncryption(sdId, true, keys.keyId);
      await this.deps.addSd(sdId, path);
      return { sdId, path, recoveryKey: keys.recoveryKey, keyId: keys.keyId, mode: keys.mode };
    } catch (err) {
      if (rowCreated) await this.deps.removeSd(sdId).catch(() => undefined);
      if (keyed) await keyService.forget(ref).catch(() => undefined);
      await cleanSdTarget(path, created);
      throw err;
    }
  }

  /** Remove the MIGRATED_TO marker so a frozen (already converted) SD is editable again. */
  async unfreeze(sdId: string): Promise<void> {
    const sd = await this.deps.db.getStorageDir(sdId);
    if (!sd) throw new Error(`Storage directory not found: ${sdId}`);
    try {
      await this.deps.fs.deleteFile(this.deps.fs.joinPath(sd.path, MIGRATED_TO_FILE));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    this.deps.registry.unfreeze(sd.path);
    await this.deps.afterUnfreeze?.();
  }
}
