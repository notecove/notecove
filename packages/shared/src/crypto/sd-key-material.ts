/**
 * Key material for one encrypted storage directory: `{SD}/keys/KEYINFO` and
 * `{SD}/keys/{slotId}.slot`.
 *
 * Every file is written exactly once by one instance, so concurrent writers and slow cloud
 * replication cannot corrupt the key set. The only mutation is whole-file deletion of a
 * slot, governed by the removal rules below (see ADR encryption-at-rest.md).
 *
 * A slot wraps the SD's content key under a key-encryption key (KEK):
 *   - passphrase slot: KEK = Argon2id(passphrase, salt, params stored in the slot)
 *   - recovery slot:   KEK = HKDF-SHA256(recoveryKeyBytes, salt, "notecove-recovery-kek")
 * The wrap is AES-256-GCM with AAD "notecove-slot-v1|keyId|slotId|kind", which binds a
 * slot to its file name, key and kind: renaming or relabelling a slot file breaks it.
 *
 * Removal rules (enforced here):
 *   - only the named slotIds are deleted; there is no "remove all others";
 *   - the last passphrase slot is never deleted;
 *   - the recovery slot is never deleted by removeSlot (only replaced by
 *     regenerateRecoveryKey, which writes the new one first);
 *   - a slot that is already gone counts as success.
 *
 * This module only talks to the raw (unencrypted) FileSystemAdapter: the key files are in
 * the plaintext allowlist and must be readable before any encryption layer exists. It must
 * stay free of Node imports; shared also runs in iOS JavaScriptCore.
 */

import type { FileSystemAdapter } from '../storage/types.js';
import { generateBase32Id, isValidBase32Id } from '../utils/id-generation.js';
import {
  AES_256_KEY_BYTES,
  AES_GCM_NONCE_BYTES,
  CryptoError,
  DEFAULT_ARGON2_PARAMS,
  type Argon2idParams,
  type CryptoProvider,
} from './crypto-provider.js';

export type SlotKind = 'passphrase' | 'recovery';

export type SdKeyErrorCode =
  | 'already-initialised'
  | 'not-initialised'
  | 'last-passphrase-slot'
  | 'recovery-slot-protected'
  | 'invalid-content-key';

export class SdKeyError extends Error {
  constructor(
    readonly code: SdKeyErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'SdKeyError';
  }
}

export interface SlotSummary {
  slotId: string;
  kind: SlotKind;
  createdAt: number;
}

export type UnlockSecret = { passphrase: string } | { recoveryKey: string };

export type UnlockResult =
  | { status: 'unlocked'; contentKey: Uint8Array; keyId: string; slotId: string }
  /** Retryable: the key files have not (all) arrived through sync yet */
  | { status: 'not-synced'; reason: 'no-keyinfo' | 'no-slots' }
  | { status: 'wrong-secret' };

export interface CreatedKeyMaterial {
  contentKey: Uint8Array;
  keyId: string;
  /** Shown to the user exactly once; never stored */
  recoveryKey: string;
}

export interface SdKeyMaterialOptions {
  /** Argon2id parameters for new passphrase slots (existing slots carry their own) */
  argon2Params?: Argon2idParams;
}

interface KeyInfoFile {
  version: 1;
  keyId: string;
  createdAt: number;
  kdf: 'argon2id';
  wrap: 'aes-256-gcm';
}

interface SlotFile {
  version: 1;
  kind: SlotKind;
  keyId: string;
  createdAt: number;
  kdf: {
    name: 'argon2id' | 'hkdf-sha256';
    salt: string;
    memoryKiB?: number;
    iterations?: number;
    parallelism?: number;
  };
  nonce: string;
  wrapped: string;
}

interface ParsedSlot {
  slotId: string;
  file: SlotFile;
}

// Bounds on KDF parameters read from a slot file, so a hostile or corrupt slot cannot
// make unlock burn unbounded memory or time.
const MAX_ARGON2_MEMORY_KIB = 1024 * 1024;
const MAX_ARGON2_ITERATIONS = 16;
const MAX_ARGON2_PARALLELISM = 16;
const SALT_BYTES = 16;
const KEY_ID_BYTES = 16;
const RECOVERY_KEY_BYTES = 32;
const RECOVERY_KEK_INFO = 'notecove-recovery-kek';
const SLOT_SUFFIX = '.slot';

const CROCKFORD = '0123456789abcdefghjkmnpqrstvwxyz';
const enc = new TextEncoder();

function toHex(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
}

function fromHex(s: unknown, bytes?: number): Uint8Array | null {
  if (typeof s !== 'string' || s.length % 2 !== 0 || !/^[0-9a-f]*$/.test(s)) return null;
  if (bytes !== undefined && s.length !== bytes * 2) return null;
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** Crockford base32 (lowercase) of arbitrary bytes; trailing bits are zero-padded. */
function base32Encode(bytes: Uint8Array): string {
  let out = '';
  let bits = 0;
  let value = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += CROCKFORD.charAt((value << (5 - bits)) & 31);
  return out;
}

/** Inverse of base32Encode for exactly `byteLength` bytes; null if chars are invalid or short. */
function base32Decode(s: string, byteLength: number): Uint8Array | null {
  const out = new Uint8Array(byteLength);
  let bits = 0;
  let value = 0;
  let pos = 0;
  for (const ch of s) {
    const idx = CROCKFORD.indexOf(ch);
    if (idx < 0) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      if (pos < byteLength) out[pos++] = (value >>> (bits - 8)) & 0xff;
      bits -= 8;
      value &= (1 << bits) - 1;
    }
  }
  return pos === byteLength ? out : null;
}

/** 16 random bytes (the NCE1 header form) to a 26-character Crockford base32 keyId. */
export function keyIdFromBytes(bytes: Uint8Array): string {
  if (bytes.length !== KEY_ID_BYTES) throw new Error(`keyId must be ${KEY_ID_BYTES} bytes`);
  return base32Encode(bytes);
}

export function keyIdToBytes(keyId: string): Uint8Array {
  const bytes = isValidBase32Id(keyId) ? base32Decode(keyId, KEY_ID_BYTES) : null;
  if (!bytes) throw new Error(`Invalid keyId: ${keyId}`);
  return bytes;
}

function formatRecoveryKey(bytes: Uint8Array): string {
  const chars = base32Encode(bytes).toUpperCase();
  return (chars.match(/.{1,4}/g) ?? []).join('-');
}

function parseRecoveryKey(input: string): Uint8Array | null {
  const normalised = input
    .toLowerCase()
    .replace(/[\s-]/g, '')
    .replace(/[il]/g, '1')
    .replace(/o/g, '0');
  return base32Decode(normalised, RECOVERY_KEY_BYTES);
}

function slotAad(keyId: string, slotId: string, kind: SlotKind): Uint8Array {
  return enc.encode(`notecove-slot-v1|${keyId}|${slotId}|${kind}`);
}

function isErrnoMissing(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'ENOENT';
}

export class SdKeyMaterial {
  private readonly argon2Params: Argon2idParams;

  constructor(
    private readonly crypto: CryptoProvider,
    private readonly fs: FileSystemAdapter,
    private readonly sdPath: string,
    options: SdKeyMaterialOptions = {}
  ) {
    this.argon2Params = options.argon2Params ?? DEFAULT_ARGON2_PARAMS;
  }

  private get keysDir(): string {
    return this.fs.joinPath(this.sdPath, 'keys');
  }

  private get keyInfoPath(): string {
    return this.fs.joinPath(this.keysDir, 'KEYINFO');
  }

  private slotPath(slotId: string): string {
    return this.fs.joinPath(this.keysDir, `${slotId}${SLOT_SUFFIX}`);
  }

  /** Generate a fresh content key and write KEYINFO plus an initial passphrase and recovery slot. */
  async create(opts: { passphrase: string }): Promise<CreatedKeyMaterial> {
    if (await this.fs.exists(this.keyInfoPath)) {
      throw new SdKeyError('already-initialised', 'This storage directory already has a key set');
    }
    await this.fs.mkdir(this.keysDir);

    const contentKey = this.crypto.randomBytes(AES_256_KEY_BYTES);
    const keyId = keyIdFromBytes(this.crypto.randomBytes(KEY_ID_BYTES));
    const recoveryBytes = this.crypto.randomBytes(RECOVERY_KEY_BYTES);

    await this.writePassphraseSlot(keyId, contentKey, opts.passphrase);
    await this.writeRecoverySlot(keyId, contentKey, recoveryBytes);

    const info: KeyInfoFile = {
      version: 1,
      keyId,
      createdAt: Date.now(),
      kdf: 'argon2id',
      wrap: 'aes-256-gcm',
    };
    await this.fs.writeFile(this.keyInfoPath, enc.encode(JSON.stringify(info)));

    return { contentKey, keyId, recoveryKey: formatRecoveryKey(recoveryBytes) };
  }

  /** The SD's keyId, or null if KEYINFO has not arrived (or is unreadable). */
  async readKeyId(): Promise<string | null> {
    return (await this.readKeyInfo())?.keyId ?? null;
  }

  async listSlots(): Promise<SlotSummary[]> {
    const keyId = await this.readKeyId();
    return (await this.readSlots(keyId)).map((s) => ({
      slotId: s.slotId,
      kind: s.file.kind,
      createdAt: s.file.createdAt,
    }));
  }

  async unlock(secret: UnlockSecret): Promise<UnlockResult> {
    const keyId = await this.readKeyId();
    if (!keyId) return { status: 'not-synced', reason: 'no-keyinfo' };
    const slots = await this.readSlots(keyId);
    if (slots.length === 0) return { status: 'not-synced', reason: 'no-slots' };

    const wanted: SlotKind = 'passphrase' in secret ? 'passphrase' : 'recovery';
    const recoveryBytes = 'recoveryKey' in secret ? parseRecoveryKey(secret.recoveryKey) : null;
    if (wanted === 'recovery' && !recoveryBytes) return { status: 'wrong-secret' };

    for (const slot of slots) {
      if (slot.file.kind !== wanted) continue;
      const kek =
        'passphrase' in secret
          ? await this.passphraseKek(secret.passphrase, slot.file)
          : this.recoveryKek(recoveryBytes as Uint8Array, slot.file);
      const nonce = fromHex(slot.file.nonce, AES_GCM_NONCE_BYTES);
      const wrapped = fromHex(slot.file.wrapped);
      if (!kek || !nonce || !wrapped) continue;
      try {
        const contentKey = this.crypto.aesGcmOpen(
          kek,
          nonce,
          wrapped,
          slotAad(keyId, slot.slotId, slot.file.kind)
        );
        return { status: 'unlocked', contentKey, keyId, slotId: slot.slotId };
      } catch (e) {
        if (!(e instanceof CryptoError)) throw e;
      }
    }
    return { status: 'wrong-secret' };
  }

  /** Add another passphrase slot for the same content key. Returns the new slotId. */
  async addPassphraseSlot(contentKey: Uint8Array, passphrase: string): Promise<string> {
    const keyId = await this.requireKeyId();
    this.requireContentKey(contentKey);
    return this.writePassphraseSlot(keyId, contentKey, passphrase);
  }

  /**
   * Replace the passphrase slot `oldSlotId` (the one the caller unlocked with) by a new one.
   * The new slot is written first; only `oldSlotId` is deleted. Never touches the recovery
   * slot. Concurrent changes on two devices leave two passphrase slots, never zero.
   */
  async changePassphrase(
    oldSlotId: string,
    contentKey: Uint8Array,
    newPassphrase: string
  ): Promise<string> {
    const keyId = await this.requireKeyId();
    this.requireContentKey(contentKey);
    const old = (await this.readSlots(keyId)).find((s) => s.slotId === oldSlotId);
    if (old?.file.kind === 'recovery') {
      throw new SdKeyError('recovery-slot-protected', 'The recovery slot cannot be replaced here');
    }
    const newSlotId = await this.writePassphraseSlot(keyId, contentKey, newPassphrase);
    await this.removeSlot([oldSlotId]);
    return newSlotId;
  }

  /**
   * Write a new recovery slot, then delete the recovery slot(s) that existed before it.
   * Returns the new recovery key, to be shown once.
   */
  async regenerateRecoveryKey(contentKey: Uint8Array): Promise<string> {
    const keyId = await this.requireKeyId();
    this.requireContentKey(contentKey);
    const previous = (await this.readSlots(keyId))
      .filter((s) => s.file.kind === 'recovery')
      .map((s) => s.slotId);
    const recoveryBytes = this.crypto.randomBytes(RECOVERY_KEY_BYTES);
    await this.writeRecoverySlot(keyId, contentKey, recoveryBytes);
    for (const id of previous) await this.deleteSlotFile(id);
    return formatRecoveryKey(recoveryBytes);
  }

  /**
   * Delete the named slots. Refuses (deleting nothing) if that would remove the last
   * passphrase slot or touch the recovery slot. Unknown or already-missing ids are ignored.
   */
  async removeSlot(slotIds: string[]): Promise<void> {
    const keyId = await this.requireKeyId();
    const slots = await this.readSlots(keyId);
    const byId = new Map(slots.map((s) => [s.slotId, s]));
    const targets = [...new Set(slotIds)].filter((id) => byId.has(id));

    if (targets.some((id) => byId.get(id)?.file.kind === 'recovery')) {
      throw new SdKeyError('recovery-slot-protected', 'The recovery slot cannot be removed');
    }
    const passphraseTotal = slots.filter((s) => s.file.kind === 'passphrase').length;
    if (targets.length > 0 && passphraseTotal - targets.length < 1) {
      throw new SdKeyError('last-passphrase-slot', 'Refusing to remove the last passphrase slot');
    }
    for (const id of targets) await this.deleteSlotFile(id);
  }

  // --- internals ---

  private requireContentKey(contentKey: Uint8Array): void {
    if (contentKey.length !== AES_256_KEY_BYTES) {
      throw new SdKeyError('invalid-content-key', 'Content key must be 32 bytes');
    }
  }

  private async requireKeyId(): Promise<string> {
    const keyId = await this.readKeyId();
    if (!keyId) throw new SdKeyError('not-initialised', 'No KEYINFO for this storage directory');
    return keyId;
  }

  private async readKeyInfo(): Promise<KeyInfoFile | null> {
    let data: Uint8Array;
    try {
      data = await this.fs.readFile(this.keyInfoPath);
    } catch {
      return null;
    }
    try {
      const j = JSON.parse(new TextDecoder().decode(data)) as Partial<KeyInfoFile>;
      if (j.version !== 1 || typeof j.keyId !== 'string' || !isValidBase32Id(j.keyId)) return null;
      return j as KeyInfoFile;
    } catch {
      return null;
    }
  }

  /** Valid slot files for `keyId` (all valid slots if keyId is null). Garbage is skipped. */
  private async readSlots(keyId: string | null): Promise<ParsedSlot[]> {
    let names: string[];
    try {
      names = await this.fs.listFiles(this.keysDir);
    } catch {
      return [];
    }
    const out: ParsedSlot[] = [];
    for (const name of names.sort()) {
      if (!name.endsWith(SLOT_SUFFIX)) continue;
      const slotId = name.slice(0, -SLOT_SUFFIX.length);
      if (!isValidBase32Id(slotId)) continue;
      let file: SlotFile | null;
      try {
        file = this.parseSlot(
          JSON.parse(new TextDecoder().decode(await this.fs.readFile(this.slotPath(slotId))))
        );
      } catch {
        file = null; // partially synced or corrupt: not available (yet)
      }
      if (file && (keyId === null || file.keyId === keyId)) out.push({ slotId, file });
    }
    return out;
  }

  private parseSlot(raw: unknown): SlotFile | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const j = raw as Partial<SlotFile>;
    if (j.version !== 1) return null;
    if (j.kind !== 'passphrase' && j.kind !== 'recovery') return null;
    if (typeof j.keyId !== 'string' || typeof j.createdAt !== 'number') return null;
    if (!fromHex(j.nonce, AES_GCM_NONCE_BYTES) || !fromHex(j.wrapped)) return null;
    const kdf = j.kdf;
    if (!kdf || !fromHex(kdf.salt)) return null;
    if (j.kind === 'passphrase') {
      const { memoryKiB, iterations, parallelism } = kdf;
      if (kdf.name !== 'argon2id') return null;
      if (
        !Number.isInteger(memoryKiB) ||
        !Number.isInteger(iterations) ||
        !Number.isInteger(parallelism)
      ) {
        return null;
      }
      if (
        (parallelism as number) < 1 ||
        (parallelism as number) > MAX_ARGON2_PARALLELISM ||
        (iterations as number) < 1 ||
        (iterations as number) > MAX_ARGON2_ITERATIONS ||
        (memoryKiB as number) < 8 * (parallelism as number) ||
        (memoryKiB as number) > MAX_ARGON2_MEMORY_KIB
      ) {
        return null;
      }
    } else if (kdf.name !== 'hkdf-sha256') {
      return null;
    }
    return j as SlotFile;
  }

  private async passphraseKek(passphrase: string, slot: SlotFile): Promise<Uint8Array | null> {
    const salt = fromHex(slot.kdf.salt);
    if (!salt) return null;
    return this.crypto.argon2id(enc.encode(passphrase.normalize('NFC')), salt, {
      memoryKiB: slot.kdf.memoryKiB as number,
      iterations: slot.kdf.iterations as number,
      parallelism: slot.kdf.parallelism as number,
      length: AES_256_KEY_BYTES,
    });
  }

  private recoveryKek(recoveryBytes: Uint8Array, slot: SlotFile): Uint8Array | null {
    const salt = fromHex(slot.kdf.salt);
    if (!salt) return null;
    return this.crypto.hkdfSha256(
      recoveryBytes,
      salt,
      enc.encode(RECOVERY_KEK_INFO),
      AES_256_KEY_BYTES
    );
  }

  private async writePassphraseSlot(
    keyId: string,
    contentKey: Uint8Array,
    passphrase: string
  ): Promise<string> {
    const salt = this.crypto.randomBytes(SALT_BYTES);
    const p = this.argon2Params;
    const kek = await this.crypto.argon2id(enc.encode(passphrase.normalize('NFC')), salt, {
      memoryKiB: p.memoryKiB,
      iterations: p.iterations,
      parallelism: p.parallelism,
      length: AES_256_KEY_BYTES,
    });
    return this.writeSlot(keyId, contentKey, kek, 'passphrase', {
      name: 'argon2id',
      salt: toHex(salt),
      memoryKiB: p.memoryKiB,
      iterations: p.iterations,
      parallelism: p.parallelism,
    });
  }

  private async writeRecoverySlot(
    keyId: string,
    contentKey: Uint8Array,
    recoveryBytes: Uint8Array
  ): Promise<string> {
    const salt = this.crypto.randomBytes(SALT_BYTES);
    const kek = this.crypto.hkdfSha256(
      recoveryBytes,
      salt,
      enc.encode(RECOVERY_KEK_INFO),
      AES_256_KEY_BYTES
    );
    return this.writeSlot(keyId, contentKey, kek, 'recovery', {
      name: 'hkdf-sha256',
      salt: toHex(salt),
    });
  }

  private async writeSlot(
    keyId: string,
    contentKey: Uint8Array,
    kek: Uint8Array,
    kind: SlotKind,
    kdf: SlotFile['kdf']
  ): Promise<string> {
    const slotId = generateBase32Id();
    const nonce = this.crypto.randomBytes(AES_GCM_NONCE_BYTES);
    const wrapped = this.crypto.aesGcmSeal(kek, nonce, contentKey, slotAad(keyId, slotId, kind));
    const file: SlotFile = {
      version: 1,
      kind,
      keyId,
      createdAt: Date.now(),
      kdf,
      nonce: toHex(nonce),
      wrapped: toHex(wrapped),
    };
    await this.fs.mkdir(this.keysDir);
    await this.fs.writeFile(this.slotPath(slotId), enc.encode(JSON.stringify(file)));
    return slotId;
  }

  /** Delete a slot file; a file that is already gone counts as success. */
  private async deleteSlotFile(slotId: string): Promise<void> {
    const path = this.slotPath(slotId);
    try {
      await this.fs.deleteFile(path);
    } catch (e) {
      if (isErrnoMissing(e) || !(await this.fs.exists(path))) return;
      throw e;
    }
  }
}
