/**
 * Node implementation of CryptoProvider.
 *
 * Node-only: import via `@notecove/shared/crypto/node`, never from the shared barrel, so iOS
 * JavaScriptCore bundles don't pull in `node:crypto`. AES-GCM, HKDF and randomness use
 * `node:crypto`. Argon2id uses `hash-wasm` because it behaves identically on every Node and
 * Electron version (native `crypto.argon2` only exists on recent Node).
 */

import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes as nodeRandomBytes,
} from 'node:crypto';
import { argon2id } from 'hash-wasm';
import {
  AES_256_KEY_BYTES,
  AES_GCM_NONCE_BYTES,
  AES_GCM_TAG_BYTES,
  CryptoError,
  type Argon2idParams,
  type CryptoProvider,
} from './crypto-provider.js';

const MIN_ARGON2_SALT_BYTES = 8;

function checkKeyAndNonce(key: Uint8Array, nonce: Uint8Array): void {
  if (key.length !== AES_256_KEY_BYTES) throw new CryptoError('AES-256-GCM key must be 32 bytes');
  if (nonce.length !== AES_GCM_NONCE_BYTES) throw new CryptoError('AES-GCM nonce must be 12 bytes');
}

export class NodeCryptoProvider implements CryptoProvider {
  randomBytes(length: number): Uint8Array {
    return new Uint8Array(nodeRandomBytes(length));
  }

  aesGcmSeal(
    key: Uint8Array,
    nonce: Uint8Array,
    plaintext: Uint8Array,
    aad?: Uint8Array
  ): Uint8Array {
    checkKeyAndNonce(key, nonce);
    const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: AES_GCM_TAG_BYTES });
    if (aad && aad.length > 0) cipher.setAAD(aad);
    const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return new Uint8Array(Buffer.concat([ct, cipher.getAuthTag()]));
  }

  aesGcmOpen(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array, aad?: Uint8Array): Uint8Array {
    checkKeyAndNonce(key, nonce);
    if (sealed.length < AES_GCM_TAG_BYTES)
      throw new CryptoError('Sealed data shorter than the GCM tag');
    const ct = sealed.subarray(0, sealed.length - AES_GCM_TAG_BYTES);
    const tag = sealed.subarray(sealed.length - AES_GCM_TAG_BYTES);
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, nonce, {
        authTagLength: AES_GCM_TAG_BYTES,
      });
      if (aad && aad.length > 0) decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      return new Uint8Array(Buffer.concat([decipher.update(ct), decipher.final()]));
    } catch {
      // Deliberately generic: don't expose why authentication failed.
      throw new CryptoError('Authentication failed');
    }
  }

  hkdfSha256(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Uint8Array {
    return new Uint8Array(hkdfSync('sha256', ikm, salt, info, length));
  }

  async argon2id(
    password: Uint8Array,
    salt: Uint8Array,
    params: Argon2idParams
  ): Promise<Uint8Array> {
    if (salt.length < MIN_ARGON2_SALT_BYTES) {
      throw new CryptoError(`Argon2id salt must be at least ${MIN_ARGON2_SALT_BYTES} bytes`);
    }
    return argon2id({
      password,
      salt,
      memorySize: params.memoryKiB,
      iterations: params.iterations,
      parallelism: params.parallelism,
      hashLength: params.length,
      outputType: 'binary',
    });
  }
}
