/**
 * Convert a storage directory between plaintext and encrypted by copying it into a new
 * directory with a new SD_ID (see SdTranscoder), then switching the profile over to the copy.
 * The original directory is left on disk, frozen with a MIGRATED_TO marker.
 */

import { readdir } from 'fs/promises';
import type { FileSystemAdapter } from '@notecove/shared';
import { generateCompactId } from '@notecove/shared';
import type { SdKeyRegistry } from '@shared/crypto/sd-key-registry';
import { SdTranscoder } from '@shared/crypto/sd-transcoder';
import type { SdKeyService, UnlockMode } from './sd-key-service';
import { cleanSdTarget, prepareSdTarget } from './sd-target';

interface StorageDirRow {
  id: string;
  name: string;
  path: string;
  encrypted?: boolean;
}

/** The slice of the database the conversion needs. */
export interface ConversionDb {
  getStorageDir(id: string): Promise<StorageDirRow | null>;
  createStorageDir(id: string, name: string, path: string): Promise<unknown>;
  setStorageDirEncryption(id: string, encrypted: boolean, keyId: string | null): Promise<void>;
  getAllStorageDirs(): Promise<{ id: string; name: string; path: string }[]>;
  getActiveStorageDir(): Promise<{ id: string } | null>;
  setActiveStorageDir(id: string): Promise<void>;
}

export interface ConversionDeps {
  /** Only required by encrypt()/decrypt(); absent in headless mode where encryption isn't wired up. */
  keyService?: SdKeyService | undefined;
  db: ConversionDb;
  fs: FileSystemAdapter;
  registry: SdKeyRegistry;
  /** Bring the new SD online (watchers, sync, UI). */
  addSd(id: string, path: string): Promise<void>;
  /** Take the old SD offline and remove it from the profile. The directory stays on disk. */
  removeSd(id: string): Promise<void>;
  /**
   * Record that the old SD's directory is now eligible for the backup-and-delete cleanup offer.
   * Recorded before removeSd() so the entry survives even if removeSd() itself fails.
   */
  recordPendingDeletion(entry: {
    sdId: string;
    path: string;
    name: string;
    wasEncrypted: boolean;
    newSdId: string;
  }): Promise<void>;
  newId?: () => string;
}

interface ConversionProgress {
  filesCopied: number;
}

interface CommonOptions {
  sdId: string;
  targetPath: string;
  name: string;
  onProgress?: (p: ConversionProgress) => void;
}

export interface EncryptOptions extends CommonOptions {
  passphrase: string;
  mode?: UnlockMode;
  localPassword?: string;
}

export type DecryptOptions = CommonOptions;

export interface ConversionResult {
  newSdId: string;
  filesCopied: number;
  /** False when the new SD is live but taking the old one out of the profile failed */
  oldSdRemoved: boolean;
}

export interface EncryptResult extends ConversionResult {
  recoveryKey: string;
  keyId: string;
}

export class SdConversionService {
  private readonly newId: () => string;

  constructor(private readonly deps: ConversionDeps) {
    this.newId = deps.newId ?? generateCompactId;
  }

  async encrypt(opts: EncryptOptions): Promise<EncryptResult> {
    const { keyService } = this.deps;
    if (!keyService) throw new Error('Encryption is not available');
    const src = await this.requireSd(opts.sdId);
    if (src.encrypted) throw new Error('This storage directory is already encrypted');
    await this.assertNameFree(opts.name);
    const created = await prepareSdTarget(src.path, opts.targetPath);
    const newSdId = this.newId();
    const targetRef = { id: newSdId, path: opts.targetPath };

    let keyed = false;
    let copied = false;
    try {
      const keys = await keyService.createSd(targetRef, {
        passphrase: opts.passphrase,
        ...(opts.mode ? { mode: opts.mode } : {}),
        ...(opts.localPassword ? { localPassword: opts.localPassword } : {}),
      });
      keyed = true;
      const filesCopied = await this.copy(src.path, opts, newSdId, true);
      copied = true;
      const oldSdRemoved = await this.switchOver(src, newSdId, opts, true, keys.keyId);
      return {
        newSdId,
        filesCopied,
        oldSdRemoved,
        recoveryKey: keys.recoveryKey,
        keyId: keys.keyId,
      };
    } catch (err) {
      if (copied) await this.thaw(src.path);
      if (keyed) await keyService.forget(targetRef).catch(() => undefined);
      await cleanSdTarget(opts.targetPath, created);
      throw err;
    }
  }

  async decrypt(opts: DecryptOptions): Promise<ConversionResult> {
    const { keyService } = this.deps;
    if (!keyService) throw new Error('Encryption is not available');
    const src = await this.requireSd(opts.sdId);
    if (!src.encrypted) throw new Error('This storage directory is not encrypted');
    if (this.deps.registry.resolve(src.path)?.state.kind !== 'unlocked') {
      throw new Error('This storage directory is locked; unlock it first');
    }
    await this.assertNameFree(opts.name);
    const created = await prepareSdTarget(src.path, opts.targetPath);
    const newSdId = this.newId();

    let copied = false;
    try {
      const filesCopied = await this.copy(src.path, opts, newSdId, false);
      copied = true;
      const oldSdRemoved = await this.switchOver(src, newSdId, opts, false, null);
      if (oldSdRemoved) {
        await keyService.forget({ id: src.id, path: src.path }).catch(() => undefined);
      }
      return { newSdId, filesCopied, oldSdRemoved };
    } catch (err) {
      if (copied) await this.thaw(src.path);
      await cleanSdTarget(opts.targetPath, created);
      throw err;
    }
  }

  // --- internals ---

  private async requireSd(id: string): Promise<StorageDirRow> {
    const row = await this.deps.db.getStorageDir(id);
    if (!row) throw new Error(`Storage directory ${id} not found`);
    return row;
  }

  private async assertNameFree(name: string): Promise<void> {
    const wanted = name.trim().toLowerCase();
    const all = await this.deps.db.getAllStorageDirs();
    if (all.some((d) => d.name.trim().toLowerCase() === wanted)) {
      throw new Error(`A storage space named "${name.trim()}" already exists`);
    }
  }

  private async copy(
    source: string,
    opts: CommonOptions,
    newSdId: string,
    targetEncrypted: boolean
  ): Promise<number> {
    const transcoder = this.makeTranscoder();
    let copied = 0;
    const result = await transcoder.transcode({
      source,
      target: opts.targetPath,
      targetEncrypted,
      newSdId,
      onEvent: (event) => {
        if (event.type === 'copied') {
          copied++;
          opts.onProgress?.({ filesCopied: copied });
        }
      },
    });
    return result.filesCopied;
  }

  /**
   * Makes the new SD live and removes the old one. Returns false when only the final removal of
   * the old SD failed (the conversion itself is complete). Any earlier failure undoes the
   * profile changes and rethrows.
   */
  private async switchOver(
    src: StorageDirRow,
    newSdId: string,
    opts: CommonOptions,
    encrypted: boolean,
    keyId: string | null
  ): Promise<boolean> {
    const { db } = this.deps;
    try {
      const wasActive = (await db.getActiveStorageDir())?.id === src.id;
      await db.createStorageDir(newSdId, opts.name, opts.targetPath);
      await db.setStorageDirEncryption(newSdId, encrypted, keyId);
      await this.deps.addSd(newSdId, opts.targetPath);
      if (wasActive) await db.setActiveStorageDir(newSdId);
    } catch (err) {
      await this.deps.removeSd(newSdId).catch(() => undefined);
      throw err;
    }
    await this.deps.recordPendingDeletion({
      sdId: src.id,
      path: src.path,
      name: src.name,
      wasEncrypted: Boolean(src.encrypted),
      newSdId,
    });
    try {
      await this.deps.removeSd(src.id);
    } catch (err) {
      console.error(`[SdConversion] Could not remove ${src.id} from the profile:`, err);
      return false;
    }
    return true;
  }

  /** Lift the freeze from a source whose conversion did not complete. */
  private async thaw(sourcePath: string): Promise<void> {
    await this.makeTranscoder().unfreeze(sourcePath);
    this.deps.registry.unfreeze(sourcePath);
  }

  private makeTranscoder(): SdTranscoder {
    return new SdTranscoder(this.deps.fs, {
      list: async (dir) =>
        (await readdir(dir, { withFileTypes: true })).map((d) => ({
          name: d.name,
          isDirectory: d.isDirectory(),
        })),
    });
  }
}
