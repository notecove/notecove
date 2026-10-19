/**
 * SdKeyService: main-process custodian of unlocked content keys for encrypted SDs.
 *
 * It feeds the SdKeyRegistry (which the EncryptingFileSystemAdapter consults) and keeps a
 * per-profile local unlock cache at `{cacheDir}/{sdId}.json`, in one of two modes:
 *
 * - passwordless: the content key is protected by Electron safeStorage (OS keyring).
 * - password: the content key is wrapped with Argon2id(local password). The local password is
 *   chosen independently of the SD passphrase, which may be shared with other people.
 *
 * Without a usable keyring (safeStorage unavailable, or the Linux `basic_text` fallback, which
 * is not real protection) only password mode is offered.
 *
 * Lock and auto-lock apply to password mode only: a passwordless SD would just unlock again
 * from the keyring.
 */

import { mkdir, readFile, rename, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import {
  AES_256_KEY_BYTES,
  AES_GCM_NONCE_BYTES,
  CryptoError,
  DEFAULT_ARGON2_PARAMS,
  type Argon2idParams,
  type CryptoProvider,
} from '@shared/crypto/crypto-provider';
import {
  SdKeyError,
  SdKeyMaterial,
  keyIdFromBytes,
  keyIdToBytes,
  type SlotSummary,
} from '@shared/crypto/sd-key-material';
import type { SdKeyRegistry } from '@shared/crypto/sd-key-registry';
import type { FileSystemAdapter } from '@notecove/shared';

export type UnlockMode = 'passwordless' | 'password';

/** The subset of Electron's `safeStorage` this service uses (mockable in tests and e2e). */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
  /** Linux only; `basic_text` means no real keyring */
  getSelectedStorageBackend?(): string;
}

/** Whether passwordless mode can be offered: a real OS keyring is in use. */
export function isPasswordlessAvailable(ss: SafeStorageLike): boolean {
  if (!ss.isEncryptionAvailable()) return false;
  return ss.getSelectedStorageBackend?.() !== 'basic_text';
}

/**
 * A non-interactive source of content keys, consulted by restore() when there is no local
 * cache. Leaves room for headless unlock; none is built yet.
 */
export interface KeySource {
  readonly name: string;
  load(sdId: string): Promise<Uint8Array | null>;
}

export interface SdRef {
  id: string;
  path: string;
}

export type SdUnlockInput =
  { passphrase: string } | { recoveryKey: string } | { localPassword: string };

export interface UnlockOptions {
  /** Desired local unlock mode when unlocking with the SD passphrase or recovery key */
  mode?: UnlockMode;
  /** Required when the resulting mode is 'password' */
  localPassword?: string;
}

export type UnlockOutcome =
  | { status: 'unlocked'; mode: UnlockMode }
  | { status: 'wrong-secret' }
  /** Retryable: keys/ has not (fully) arrived through sync */
  | { status: 'not-synced' }
  | { status: 'local-password-required' }
  /** Unlocking with a local password, but this profile has no cached key for the SD */
  | { status: 'no-cached-key' };

export interface RestoreResult {
  state: 'unlocked' | 'locked';
  /** Cached unlock mode, or null when there is no (valid) cache */
  mode: UnlockMode | null;
}

export interface SdKeyServiceStatus {
  mode: UnlockMode | null;
  state: 'unlocked' | 'locked' | 'unregistered';
}

export interface SdKeyServiceDeps {
  crypto: CryptoProvider;
  registry: SdKeyRegistry;
  safeStorage: SafeStorageLike;
  /** Per-profile directory for unlock caches, e.g. `profiles/{id}/sd-keys` */
  cacheDir: string;
  /** Used to read `keys/` in the SD (plaintext files, so any plain adapter works) */
  sdFs: FileSystemAdapter;
  /** Argon2id cost for local-password wrapping and new SD passphrase slots */
  argon2Params?: Argon2idParams;
  keySources?: KeySource[];
}

interface CacheFile {
  version: 1;
  keyId: string;
  mode: UnlockMode;
  /** passwordless: base64 of safeStorage.encryptString(base64(contentKey)) */
  safeStorage?: string;
  /** password: Argon2id-wrapped content key */
  password?: {
    salt: string;
    nonce: string;
    wrapped: string;
    memoryKiB: number;
    iterations: number;
    parallelism: number;
  };
}

const LOCAL_SALT_BYTES = 16;
const MAX_ARGON2_MEMORY_KIB = 1024 * 1024;
const MAX_ARGON2_ITERATIONS = 16;
const MAX_ARGON2_PARALLELISM = 16;
const enc = new TextEncoder();

const toHex = (b: Uint8Array): string => Buffer.from(b).toString('hex');
const fromHex = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'hex'));

function localAad(sdId: string, keyId: string): Uint8Array {
  return enc.encode(`notecove-local-unlock-v1|${sdId}|${keyId}`);
}

export class SdKeyService {
  private readonly argon2Params: Argon2idParams;

  constructor(private readonly deps: SdKeyServiceDeps) {
    this.argon2Params = deps.argon2Params ?? DEFAULT_ARGON2_PARAMS;
  }

  /** Whether passwordless mode can be offered: a real OS keyring is in use. */
  passwordlessAvailable(): boolean {
    return isPasswordlessAvailable(this.deps.safeStorage);
  }

  /**
   * Startup: bring the SD to its cached state. Passwordless caches (and KeySources) unlock;
   * everything else registers the SD locked. Never throws on a bad or stale cache.
   */
  async restore(sd: SdRef): Promise<RestoreResult> {
    const cache = await this.readCache(sd.id);

    if (cache?.mode === 'passwordless' && this.passwordlessAvailable()) {
      const key = this.readPasswordlessKey(cache);
      if (key && (await this.matchesKeyInfo(sd, cache.keyId))) {
        this.deps.registry.registerUnlocked(sd.path, keyIdToBytes(cache.keyId), key);
        key.fill(0);
        return { state: 'unlocked', mode: 'passwordless' };
      }
      key?.fill(0);
    }

    if (!cache) {
      for (const source of this.deps.keySources ?? []) {
        const key = await source.load(sd.id);
        if (!key) continue;
        const keyId = await this.readKeyId(sd);
        if (keyId) {
          this.deps.registry.registerUnlocked(sd.path, keyIdToBytes(keyId), key);
          key.fill(0);
          return { state: 'unlocked', mode: null };
        }
        key.fill(0);
      }
    }

    this.deps.registry.registerLocked(sd.path);
    return { state: 'locked', mode: cache?.mode ?? null };
  }

  /**
   * Unlock with the SD passphrase / recovery key (first unlock on this profile, or after the
   * local cache was lost), or with the local password (password mode).
   */
  async unlock(sd: SdRef, input: SdUnlockInput, opts: UnlockOptions = {}): Promise<UnlockOutcome> {
    if ('localPassword' in input) return this.unlockWithLocalPassword(sd, input.localPassword);

    const existing = await this.readCache(sd.id);
    const requested = opts.mode ?? existing?.mode ?? 'passwordless';
    // No usable keyring: password mode is the only option
    const mode: UnlockMode = this.passwordlessAvailable() ? requested : 'password';
    if (mode === 'password' && !opts.localPassword) return { status: 'local-password-required' };

    const material = this.material(sd);
    const result = await material.unlock(input);
    if (result.status === 'not-synced') return { status: 'not-synced' };
    if (result.status === 'wrong-secret') return { status: 'wrong-secret' };

    try {
      await this.writeCache(sd.id, result.keyId, result.contentKey, mode, opts.localPassword);
      this.deps.registry.registerUnlocked(sd.path, keyIdToBytes(result.keyId), result.contentKey);
    } finally {
      result.contentKey.fill(0);
    }
    return { status: 'unlocked', mode };
  }

  /**
   * Create the key set for a new encrypted SD (KEYINFO plus passphrase and recovery slots),
   * register it unlocked and cache the key locally. The recovery key is returned once and
   * is not stored anywhere.
   */
  async createSd(
    sd: SdRef,
    input: { passphrase: string; mode?: UnlockMode; localPassword?: string }
  ): Promise<{ keyId: string; recoveryKey: string; mode: UnlockMode }> {
    const requested = input.mode ?? 'passwordless';
    const mode: UnlockMode = this.passwordlessAvailable() ? requested : 'password';
    if (mode === 'password' && !input.localPassword) {
      throw new Error('A local password is required for password mode');
    }

    const created = await this.material(sd).create({ passphrase: input.passphrase });
    try {
      await this.writeCache(sd.id, created.keyId, created.contentKey, mode, input.localPassword);
      this.deps.registry.registerUnlocked(sd.path, keyIdToBytes(created.keyId), created.contentKey);
    } finally {
      created.contentKey.fill(0);
    }
    return { keyId: created.keyId, recoveryKey: created.recoveryKey, mode };
  }

  /** Lock a password-mode SD: forget the key in memory. Passwordless SDs cannot be locked. */
  async lock(sd: SdRef): Promise<{ status: 'locked' } | { status: 'not-lockable' }> {
    const cache = await this.readCache(sd.id);
    if (cache?.mode !== 'password') return { status: 'not-lockable' };
    this.deps.registry.lock(sd.path);
    return { status: 'locked' };
  }

  async status(sd: SdRef): Promise<SdKeyServiceStatus> {
    const cache = await this.readCache(sd.id);
    const resolved = this.deps.registry.resolve(sd.path);
    return {
      mode: cache?.mode ?? null,
      state: resolved ? resolved.state.kind : 'unregistered',
    };
  }

  /** Switch the local unlock mode of an unlocked SD. */
  async setUnlockMode(
    sd: SdRef,
    mode: UnlockMode,
    localPassword?: string
  ): Promise<
    | { status: 'changed'; mode: UnlockMode }
    | { status: 'locked' }
    | { status: 'local-password-required' }
    | { status: 'passwordless-unavailable' }
  > {
    if (mode === 'passwordless' && !this.passwordlessAvailable()) {
      return { status: 'passwordless-unavailable' };
    }
    if (mode === 'password' && !localPassword) return { status: 'local-password-required' };

    const held = this.heldKey(sd);
    if (!held) return { status: 'locked' };
    try {
      await this.writeCache(sd.id, held.keyId, held.contentKey, mode, localPassword);
    } finally {
      held.contentKey.fill(0);
    }
    return { status: 'changed', mode };
  }

  async changeLocalPassword(
    sd: SdRef,
    oldPassword: string,
    newPassword: string
  ): Promise<{ status: 'changed' } | { status: 'wrong-secret' } | { status: 'not-password-mode' }> {
    const cache = await this.readCache(sd.id);
    if (cache?.mode !== 'password') return { status: 'not-password-mode' };
    const key = await this.unwrapPassword(sd.id, cache, oldPassword);
    if (!key) return { status: 'wrong-secret' };
    try {
      await this.writeCache(sd.id, cache.keyId, key, 'password', newPassword);
    } finally {
      key.fill(0);
    }
    return { status: 'changed' };
  }

  /**
   * Replace the SD passphrase. The new slot is written before the old one is removed; the
   * recovery key keeps working. This does not revoke anyone who already has the content key.
   */
  async changeSdPassphrase(
    sd: SdRef,
    oldPassphrase: string,
    newPassphrase: string
  ): Promise<{ status: 'changed' } | { status: 'wrong-secret' } | { status: 'not-synced' }> {
    const material = this.material(sd);
    const result = await material.unlock({ passphrase: oldPassphrase });
    if (result.status === 'not-synced') return { status: 'not-synced' };
    if (result.status === 'wrong-secret') return { status: 'wrong-secret' };
    try {
      await material.changePassphrase(result.slotId, result.contentKey, newPassphrase);
    } finally {
      result.contentKey.fill(0);
    }
    return { status: 'changed' };
  }

  /** Key slots on disk for the SD (passphrase and recovery), oldest first as stored */
  async listSlots(sd: SdRef): Promise<SlotSummary[]> {
    return this.material(sd).listSlots();
  }

  /**
   * Remove one key slot, e.g. a passphrase that was shared with someone. Refused (nothing
   * deleted) for the last passphrase slot and for the recovery slot. This does not rotate the
   * content key: anyone who already unlocked the SD still holds it.
   */
  async removeSlot(
    sd: SdRef,
    slotId: string
  ): Promise<
    | { status: 'removed' }
    | { status: 'refused'; reason: 'last-passphrase-slot' | 'recovery-slot-protected' }
  > {
    try {
      await this.material(sd).removeSlot([slotId]);
      return { status: 'removed' };
    } catch (err) {
      if (
        err instanceof SdKeyError &&
        (err.code === 'last-passphrase-slot' || err.code === 'recovery-slot-protected')
      ) {
        return { status: 'refused', reason: err.code };
      }
      throw err;
    }
  }

  /** Drop everything held for the SD (it is being removed from this profile). */
  async forget(sd: SdRef): Promise<void> {
    this.deps.registry.unregister(sd.path);
    await rm(this.cachePath(sd.id), { force: true });
  }

  // --- internals ---

  private material(sd: SdRef): SdKeyMaterial {
    return new SdKeyMaterial(this.deps.crypto, this.deps.sdFs, sd.path, {
      argon2Params: this.argon2Params,
    });
  }

  private cachePath(sdId: string): string {
    return join(this.deps.cacheDir, `${sdId}.json`);
  }

  private async readKeyId(sd: SdRef): Promise<string | null> {
    try {
      return await this.material(sd).readKeyId();
    } catch {
      return null;
    }
  }

  /** True unless KEYINFO is readable and names a different key. */
  private async matchesKeyInfo(sd: SdRef, cachedKeyId: string): Promise<boolean> {
    const keyId = await this.readKeyId(sd);
    return keyId === null || keyId === cachedKeyId;
  }

  /** A copy of the registry's current key for the SD, or null if it is not unlocked. */
  private heldKey(sd: SdRef): { keyId: string; contentKey: Uint8Array } | null {
    const resolved = this.deps.registry.resolve(sd.path);
    if (resolved?.state.kind !== 'unlocked') return null;
    return {
      keyId: keyIdFromBytes(resolved.state.keyId),
      contentKey: resolved.state.contentKey.slice(),
    };
  }

  private async unlockWithLocalPassword(sd: SdRef, password: string): Promise<UnlockOutcome> {
    const cache = await this.readCache(sd.id);
    if (cache?.mode !== 'password') return { status: 'no-cached-key' };
    const key = await this.unwrapPassword(sd.id, cache, password);
    if (!key) return { status: 'wrong-secret' };
    try {
      this.deps.registry.registerUnlocked(sd.path, keyIdToBytes(cache.keyId), key);
    } finally {
      key.fill(0);
    }
    return { status: 'unlocked', mode: 'password' };
  }

  private readPasswordlessKey(cache: CacheFile): Uint8Array | null {
    if (!cache.safeStorage) return null;
    try {
      const b64 = this.deps.safeStorage.decryptString(Buffer.from(cache.safeStorage, 'base64'));
      const key = new Uint8Array(Buffer.from(b64, 'base64'));
      return key.length === AES_256_KEY_BYTES ? key : null;
    } catch {
      return null;
    }
  }

  private async unwrapPassword(
    sdId: string,
    cache: CacheFile,
    password: string
  ): Promise<Uint8Array | null> {
    const p = cache.password;
    if (
      !p ||
      p.memoryKiB > MAX_ARGON2_MEMORY_KIB ||
      p.iterations > MAX_ARGON2_ITERATIONS ||
      p.parallelism > MAX_ARGON2_PARALLELISM
    ) {
      return null;
    }
    const kek = await this.deps.crypto.argon2id(enc.encode(password), fromHex(p.salt), {
      memoryKiB: p.memoryKiB,
      iterations: p.iterations,
      parallelism: p.parallelism,
      length: AES_256_KEY_BYTES,
    });
    try {
      return this.deps.crypto.aesGcmOpen(
        kek,
        fromHex(p.nonce),
        fromHex(p.wrapped),
        localAad(sdId, cache.keyId)
      );
    } catch (e) {
      if (e instanceof CryptoError) return null;
      throw e;
    } finally {
      kek.fill(0);
    }
  }

  private async writeCache(
    sdId: string,
    keyId: string,
    contentKey: Uint8Array,
    mode: UnlockMode,
    localPassword?: string
  ): Promise<void> {
    const file: CacheFile = { version: 1, keyId, mode };
    if (mode === 'passwordless') {
      file.safeStorage = this.deps.safeStorage
        .encryptString(Buffer.from(contentKey).toString('base64'))
        .toString('base64');
    } else {
      if (!localPassword) throw new Error('A local password is required for password mode');
      const params = this.argon2Params;
      const salt = this.deps.crypto.randomBytes(LOCAL_SALT_BYTES);
      const nonce = this.deps.crypto.randomBytes(AES_GCM_NONCE_BYTES);
      const kek = await this.deps.crypto.argon2id(enc.encode(localPassword), salt, {
        ...params,
        length: AES_256_KEY_BYTES,
      });
      try {
        const wrapped = this.deps.crypto.aesGcmSeal(kek, nonce, contentKey, localAad(sdId, keyId));
        file.password = {
          salt: toHex(salt),
          nonce: toHex(nonce),
          wrapped: toHex(wrapped),
          memoryKiB: params.memoryKiB,
          iterations: params.iterations,
          parallelism: params.parallelism,
        };
      } finally {
        kek.fill(0);
      }
    }

    await mkdir(this.deps.cacheDir, { recursive: true });
    const target = this.cachePath(sdId);
    const tmp = `${target}.tmp`;
    await writeFile(tmp, JSON.stringify(file), { mode: 0o600 });
    await rename(tmp, target);
  }

  private async readCache(sdId: string): Promise<CacheFile | null> {
    let raw: string;
    try {
      raw = await readFile(this.cachePath(sdId), 'utf8');
    } catch {
      return null;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<CacheFile>;
      if (
        parsed.version !== 1 ||
        typeof parsed.keyId !== 'string' ||
        (parsed.mode !== 'passwordless' && parsed.mode !== 'password')
      ) {
        return null;
      }
      return parsed as CacheFile;
    } catch {
      return null;
    }
  }
}
