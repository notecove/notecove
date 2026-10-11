/**
 * Convert a storage directory between plaintext and encrypted by copying it into a new
 * directory with a new SD_ID (see SdTranscoder), then switching the profile over to the copy.
 * The original directory is left on disk, frozen with a MIGRATED_TO marker.
 */

import { mkdir, readdir, rm } from 'fs/promises';
import { resolve, sep } from 'path';
import type { FileSystemAdapter } from '@notecove/shared';
import { generateCompactId } from '@notecove/shared';
import type { SdKeyRegistry } from '@shared/crypto/sd-key-registry';
import { SdTranscoder } from '@shared/crypto/sd-transcoder';
import type { SdKeyService, UnlockMode } from './sd-key-service';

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
  getAllStorageDirs(): Promise<{ name: string }[]>;
  getActiveStorageDir(): Promise<{ id: string } | null>;
  setActiveStorageDir(id: string): Promise<void>;
}

export interface ConversionDeps {
  keyService: SdKeyService;
  db: ConversionDb;
  fs: FileSystemAdapter;
  registry: SdKeyRegistry;
  /** Bring the new SD online (watchers, sync, UI). */
  addSd(id: string, path: string): Promise<void>;
  /** Take the old SD offline and remove it from the profile. The directory stays on disk. */
  removeSd(id: string): Promise<void>;
  newId?: () => string;
}

export interface ConversionProgress {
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
    const src = await this.requireSd(opts.sdId);
    if (src.encrypted) throw new Error('This storage directory is already encrypted');
    await this.assertNameFree(opts.name);
    const created = await this.prepareTarget(src.path, opts.targetPath);
    const newSdId = this.newId();
    const targetRef = { id: newSdId, path: opts.targetPath };

    let keyed = false;
    let copied = false;
    try {
      const keys = await this.deps.keyService.createSd(targetRef, {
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
      if (keyed) await this.deps.keyService.forget(targetRef).catch(() => undefined);
      await this.cleanTarget(opts.targetPath, created);
      throw err;
    }
  }

  async decrypt(opts: DecryptOptions): Promise<ConversionResult> {
    const src = await this.requireSd(opts.sdId);
    if (!src.encrypted) throw new Error('This storage directory is not encrypted');
    if (this.deps.registry.resolve(src.path)?.state.kind !== 'unlocked') {
      throw new Error('This storage directory is locked; unlock it first');
    }
    await this.assertNameFree(opts.name);
    const created = await this.prepareTarget(src.path, opts.targetPath);
    const newSdId = this.newId();

    let copied = false;
    try {
      const filesCopied = await this.copy(src.path, opts, newSdId, false);
      copied = true;
      const oldSdRemoved = await this.switchOver(src, newSdId, opts, false, null);
      if (oldSdRemoved) {
        await this.deps.keyService.forget({ id: src.id, path: src.path }).catch(() => undefined);
      }
      return { newSdId, filesCopied, oldSdRemoved };
    } catch (err) {
      if (copied) await this.thaw(src.path);
      await this.cleanTarget(opts.targetPath, created);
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

  /** Validates the target and creates it if missing. Returns true when we created it. */
  private async prepareTarget(sourcePath: string, targetPath: string): Promise<boolean> {
    const s = resolve(sourcePath);
    const t = resolve(targetPath);
    if (t === s || t.startsWith(s + sep)) {
      throw new Error('The new location cannot be inside the storage directory being converted');
    }
    if (s.startsWith(t + sep)) {
      throw new Error('The new location cannot contain the storage directory being converted');
    }
    let entries: string[] | null;
    try {
      entries = await readdir(t);
    } catch {
      entries = null;
    }
    if (entries && entries.length > 0) {
      throw new Error('The new location is not empty');
    }
    if (entries) return false;
    await mkdir(t, { recursive: true });
    return true;
  }

  private async cleanTarget(targetPath: string, created: boolean): Promise<void> {
    try {
      if (created) {
        await rm(targetPath, { recursive: true, force: true });
        return;
      }
      for (const name of await readdir(targetPath)) {
        await rm(resolve(targetPath, name), { recursive: true, force: true });
      }
    } catch {
      // best effort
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
