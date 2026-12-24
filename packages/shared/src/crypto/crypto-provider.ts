/**
 * Platform-neutral crypto interface for encrypted Storage Directories.
 *
 * This file must stay free of Node imports: `@notecove/shared` also runs inside iOS
 * JavaScriptCore. Implementations live next to it (`node-crypto-provider.ts`, exported from the
 * Node-only `@notecove/shared/crypto/node` subpath). See ADR security/encryption-at-rest.md.
 */

/** Thrown for any authentication, parameter or input failure. Messages never contain secrets. */
export class CryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CryptoError';
  }
}

export interface Argon2idParams {
  /** Memory cost in KiB */
  memoryKiB: number;
  /** Number of passes (time cost) */
  iterations: number;
  parallelism: number;
  /** Output length in bytes */
  length: number;
}

/**
 * Production passphrase KDF cost. Above the OWASP minimum (19 MiB, t=2, p=1); stored in each
 * key slot so it can be raised later without breaking existing slots.
 */
export const DEFAULT_ARGON2_PARAMS: Argon2idParams = {
  memoryKiB: 64 * 1024,
  iterations: 3,
  parallelism: 1,
  length: 32,
};

export const AES_256_KEY_BYTES = 32;
export const AES_GCM_NONCE_BYTES = 12;
export const AES_GCM_TAG_BYTES = 16;

export interface CryptoProvider {
  /** Cryptographically secure random bytes */
  randomBytes(length: number): Uint8Array;

  /** AES-256-GCM. Returns `ciphertext || tag(16)`. */
  aesGcmSeal(
    key: Uint8Array,
    nonce: Uint8Array,
    plaintext: Uint8Array,
    aad?: Uint8Array
  ): Uint8Array;

  /** AES-256-GCM. Input is `ciphertext || tag(16)`. Throws {@link CryptoError} if authentication fails. */
  aesGcmOpen(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array, aad?: Uint8Array): Uint8Array;

  /** HKDF-SHA256 (RFC 5869) */
  hkdfSha256(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Uint8Array;

  /** Argon2id (RFC 9106). Salt must be at least 8 bytes. */
  argon2id(password: Uint8Array, salt: Uint8Array, params: Argon2idParams): Promise<Uint8Array>;
}
