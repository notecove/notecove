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
import { inspectSdPath, assertNotEncryptedSd, type SdPathInfo } from './sd-inspect';
import { keyIdFromBytes } from '@shared/crypto/sd-key-material';
import type { SdUnlockInput, UnlockMode } from './sd-key-service';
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

export interface AttachEncryptedOptions {
  name: string;
  path: string;
  /** The SD passphrase or the recovery key */
  secret: Extract<SdUnlockInput, { passphrase: string } | { recoveryKey: string }>;
  mode?: UnlockMode;
  localPassword?: string;
}

export type AttachEncryptedResult =
  | { status: 'attached'; sdId: string; keyId: string; mode: UnlockMode }
  | { status: 'wrong-secret' }
  /** Retryable: keys/ has not (fully) arrived through sync */
  | { status: 'not-synced' }
  | { status: 'local-password-required' };

/** Why an attach was refused: `invalid` is a bad request, `conflict` clashes with existing state. */
export class AttachEncryptedError extends Error {
  constructor(
    readonly kind: 'invalid' | 'conflict',
    message: string
  ) {
    super(message);
    this.name = 'AttachEncryptedError';
  }
}

export { inspectSdPath, assertNotEncryptedSd };
export type { SdPathInfo };

export class SdOperations {
  private readonly conversion: SdConversionService;
  private readonly newId: () => string;

  constructor(private readonly deps: SdOperationsDeps) {
    this.conversion = new SdConversionService(deps);
    this.newId = deps.newId ?? generateCompactId;
  }

  async encrypt(opts: EncryptOptions): Promise<EncryptResult> {
    if (!this.deps.keyService) throw new Error('Encryption is not available');
    return this.conversion.encrypt(opts);
  }

  async decrypt(opts: DecryptOptions): Promise<ConversionResult> {
    if (!this.deps.keyService) throw new Error('Encryption is not available');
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
    if (!keyService) throw new Error('Encryption is not available');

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

  /** What is at `path`: is it a storage directory, and is it encrypted. Never throws. */
  inspectPath(path: string): Promise<SdPathInfo> {
    return inspectSdPath(this.deps.fs, path);
  }

  /**
   * Add an existing encrypted storage directory to this profile, unlocking it with its
   * passphrase or recovery key. Secret problems come back as a status so callers can re-prompt;
   * nothing is added in that case.
   */
  async attachEncrypted(opts: AttachEncryptedOptions): Promise<AttachEncryptedResult> {
    const name = opts.name.trim();
    if (!name || name.includes('/') || name.includes('\\')) {
      throw new AttachEncryptedError(
        'invalid',
        'Invalid name: must be non-empty and contain no path separators'
      );
    }
    const info = await this.inspectPath(opts.path);
    if (!info.isSd || !info.sdId) {
      throw new AttachEncryptedError('invalid', 'That folder is not a NoteCove storage directory');
    }
    // A torn/empty SD_VERSION mid-sync says nothing about encryption yet; let the caller retry
    if (!info.encrypted && info.versionPending) return { status: 'not-synced' };
    if (!info.encrypted) {
      throw new AttachEncryptedError('invalid', 'That storage directory is not encrypted');
    }
    const sdId = info.sdId;

    const all = await this.deps.db.getAllStorageDirs();
    if (all.some((d) => d.id === sdId || d.path === opts.path)) {
      throw new AttachEncryptedError(
        'conflict',
        'That storage directory is already in this profile'
      );
    }
    const wanted = name.toLowerCase();
    if (all.some((d) => d.name.trim().toLowerCase() === wanted)) {
      throw new AttachEncryptedError('conflict', `A storage space named "${name}" already exists`);
    }

    const ref = { id: sdId, path: opts.path };
    const { keyService } = this.deps;
    if (!keyService) throw new Error('Encryption is not available');
    const outcome = await keyService.unlock(ref, opts.secret, {
      ...(opts.mode ? { mode: opts.mode } : {}),
      ...(opts.localPassword ? { localPassword: opts.localPassword } : {}),
    });
    if (outcome.status === 'wrong-secret' || outcome.status === 'not-synced') {
      return { status: outcome.status };
    }
    if (outcome.status !== 'unlocked') return { status: 'local-password-required' };

    let rowCreated = false;
    try {
      // Sync may have changed the folder since the first look; make sure we unlocked what we meant to
      const after = await this.inspectPath(opts.path);
      if (after.sdId !== sdId || !after.encrypted) {
        throw new AttachEncryptedError('conflict', 'The storage directory changed while unlocking');
      }
      const state = this.deps.registry.resolve(opts.path)?.state;
      if (state?.kind !== 'unlocked') throw new Error('Storage directory did not unlock');
      const keyId = keyIdFromBytes(state.keyId);
      await this.deps.db.createStorageDir(sdId, name, opts.path);
      rowCreated = true;
      await this.deps.db.setStorageDirEncryption(sdId, true, keyId);
      await this.deps.addSd(sdId, opts.path);
      return { status: 'attached', sdId, keyId, mode: outcome.mode };
    } catch (err) {
      if (rowCreated) await this.deps.removeSd(sdId).catch(() => undefined);
      await keyService.forget(ref).catch(() => undefined);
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
