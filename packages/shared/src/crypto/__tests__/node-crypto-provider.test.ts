import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeCryptoProvider } from '../node-crypto-provider';
import { CryptoError, DEFAULT_ARGON2_PARAMS } from '../crypto-provider';

const vectors = JSON.parse(
  readFileSync(join(__dirname, 'vectors', 'crypto-vectors.json'), 'utf8')
) as {
  aesGcm: {
    name: string;
    key: string;
    nonce: string;
    aad: string;
    plaintext: string;
    sealed: string;
  }[];
  hkdfSha256: {
    name: string;
    ikm: string;
    salt: string;
    info: string;
    length: number;
    okm: string;
  }[];
  argon2id: {
    name: string;
    password: string;
    salt: string;
    memoryKiB: number;
    iterations: number;
    parallelism: number;
    length: number;
    hash: string;
  }[];
};

const hex = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'hex'));
const toHex = (b: Uint8Array): string => Buffer.from(b).toString('hex');

describe('NodeCryptoProvider', () => {
  const crypto = new NodeCryptoProvider();

  describe('aesGcm known answers', () => {
    it.each(vectors.aesGcm)('seals $name', (v) => {
      const sealed = crypto.aesGcmSeal(hex(v.key), hex(v.nonce), hex(v.plaintext), hex(v.aad));
      expect(toHex(sealed)).toBe(v.sealed);
    });

    it.each(vectors.aesGcm)('opens $name', (v) => {
      const plain = crypto.aesGcmOpen(hex(v.key), hex(v.nonce), hex(v.sealed), hex(v.aad));
      expect(toHex(plain)).toBe(v.plaintext);
    });
  });

  describe('aesGcm rejection', () => {
    const key = hex('00'.repeat(32));
    const nonce = hex('00'.repeat(12));
    const plaintext = new TextEncoder().encode('secret note');
    const sealed = (): Uint8Array => crypto.aesGcmSeal(key, nonce, plaintext);

    it('round-trips', () => {
      expect(toHex(crypto.aesGcmOpen(key, nonce, sealed()))).toBe(toHex(plaintext));
    });

    it('rejects a flipped ciphertext bit', () => {
      const s = sealed();
      s[0] = (s[0] ?? 0) ^ 1;
      expect(() => crypto.aesGcmOpen(key, nonce, s)).toThrow(CryptoError);
    });

    it('rejects a flipped tag bit', () => {
      const s = sealed();
      const last = s.length - 1;
      s[last] = (s[last] ?? 0) ^ 1;
      expect(() => crypto.aesGcmOpen(key, nonce, s)).toThrow(CryptoError);
    });

    it('rejects the wrong key', () => {
      expect(() => crypto.aesGcmOpen(hex('01'.repeat(32)), nonce, sealed())).toThrow(CryptoError);
    });

    it('rejects the wrong nonce', () => {
      expect(() => crypto.aesGcmOpen(key, hex('01'.repeat(12)), sealed())).toThrow(CryptoError);
    });

    it('rejects different aad', () => {
      const withAad = crypto.aesGcmSeal(key, nonce, plaintext, hex('aabb'));
      expect(() => crypto.aesGcmOpen(key, nonce, withAad, hex('aabc'))).toThrow(CryptoError);
      expect(() => crypto.aesGcmOpen(key, nonce, withAad)).toThrow(CryptoError);
    });

    it('rejects input shorter than a tag', () => {
      expect(() => crypto.aesGcmOpen(key, nonce, new Uint8Array(15))).toThrow(CryptoError);
    });

    it('rejects bad key and nonce lengths', () => {
      expect(() => crypto.aesGcmSeal(new Uint8Array(16), nonce, plaintext)).toThrow(CryptoError);
      expect(() => crypto.aesGcmSeal(key, new Uint8Array(8), plaintext)).toThrow(CryptoError);
    });

    it('never leaks plaintext in the error message', () => {
      const s = sealed();
      s[0] = (s[0] ?? 0) ^ 1;
      try {
        crypto.aesGcmOpen(key, nonce, s);
        throw new Error('expected throw');
      } catch (e) {
        expect(String(e)).not.toContain('secret note');
      }
    });
  });

  describe('hkdfSha256 known answers', () => {
    it.each(vectors.hkdfSha256)('derives $name', (v) => {
      const okm = crypto.hkdfSha256(hex(v.ikm), hex(v.salt), hex(v.info), v.length);
      expect(toHex(okm)).toBe(v.okm);
    });

    it('derives different keys for different salts', () => {
      const ikm = hex('11'.repeat(32));
      const info = new TextEncoder().encode('x');
      const a = crypto.hkdfSha256(ikm, hex('aa'.repeat(32)), info, 32);
      const b = crypto.hkdfSha256(ikm, hex('bb'.repeat(32)), info, 32);
      expect(toHex(a)).not.toBe(toHex(b));
    });
  });

  describe('randomBytes', () => {
    it('returns the requested length', () => {
      expect(crypto.randomBytes(0)).toHaveLength(0);
      expect(crypto.randomBytes(12)).toHaveLength(12);
      expect(crypto.randomBytes(32)).toHaveLength(32);
    });

    it('does not repeat', () => {
      const seen = new Set<string>();
      for (let i = 0; i < 1000; i++) seen.add(toHex(crypto.randomBytes(12)));
      expect(seen.size).toBe(1000);
    });
  });

  describe('argon2id', () => {
    it.each(vectors.argon2id)('matches the reference for $name', async (v) => {
      const hash = await crypto.argon2id(new TextEncoder().encode(v.password), hex(v.salt), {
        memoryKiB: v.memoryKiB,
        iterations: v.iterations,
        parallelism: v.parallelism,
        length: v.length,
      });
      expect(toHex(hash)).toBe(v.hash);
    });

    it('produces different output for a different passphrase', async () => {
      const params = { memoryKiB: 64, iterations: 1, parallelism: 1, length: 32 };
      const salt = hex('00'.repeat(16));
      const a = await crypto.argon2id(new TextEncoder().encode('a'), salt, params);
      const b = await crypto.argon2id(new TextEncoder().encode('b'), salt, params);
      expect(toHex(a)).not.toBe(toHex(b));
    });

    it('rejects a salt shorter than 8 bytes', async () => {
      await expect(
        crypto.argon2id(new TextEncoder().encode('a'), new Uint8Array(4), DEFAULT_ARGON2_PARAMS)
      ).rejects.toThrow(CryptoError);
    });

    it('uses production parameters no weaker than the OWASP minimum', () => {
      expect(DEFAULT_ARGON2_PARAMS.memoryKiB).toBeGreaterThanOrEqual(19 * 1024);
      expect(DEFAULT_ARGON2_PARAMS.iterations).toBeGreaterThanOrEqual(2);
      expect(DEFAULT_ARGON2_PARAMS.length).toBe(32);
    });
  });
});
