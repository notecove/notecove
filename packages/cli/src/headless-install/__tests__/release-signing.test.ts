import { generateKeyPairSync, sign, type KeyObject } from 'crypto';

import { publicKeyFromHex, verifyManifestSignature } from '../release-signing';

// Uses a freshly generated in-test keypair rather than the repo's real signing key (which
// is intentionally kept outside the repo and never committed), signing with the raw
// private KeyObject directly so no PEM/file handling is needed here.
function generateTestKeypair(): { publicKeyHex: string; privateKey: KeyObject } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyHex = publicKey
    .export({ format: 'der', type: 'spki' })
    .subarray(12)
    .toString('hex');
  return { publicKeyHex, privateKey };
}

function signBytes(bytes: Buffer, privateKey: KeyObject): string {
  return sign(null, bytes, privateKey).toString('base64');
}

describe('verifyManifestSignature', () => {
  it('verifies a genuine signature from the matching key', () => {
    const { publicKeyHex, privateKey } = generateTestKeypair();
    const manifestBytes = Buffer.from('{"version":"1.4.0"}');
    const signatureBase64 = signBytes(manifestBytes, privateKey);

    expect(verifyManifestSignature(manifestBytes, signatureBase64, publicKeyHex)).toBe(true);
  });

  it('rejects a signature when the manifest bytes have been tampered with', () => {
    const { publicKeyHex, privateKey } = generateTestKeypair();
    const manifestBytes = Buffer.from('{"version":"1.4.0"}');
    const signatureBase64 = signBytes(manifestBytes, privateKey);
    const tamperedBytes = Buffer.from('{"version":"1.4.1"}');

    expect(verifyManifestSignature(tamperedBytes, signatureBase64, publicKeyHex)).toBe(false);
  });

  it('rejects a signature produced by a different keypair', () => {
    const { privateKey } = generateTestKeypair();
    const { publicKeyHex: otherPublicKeyHex } = generateTestKeypair();
    const manifestBytes = Buffer.from('{"version":"1.4.0"}');
    const signatureBase64 = signBytes(manifestBytes, privateKey);

    expect(verifyManifestSignature(manifestBytes, signatureBase64, otherPublicKeyHex)).toBe(false);
  });

  it('returns false (does not throw) on a malformed base64 signature', () => {
    const { publicKeyHex } = generateTestKeypair();
    const manifestBytes = Buffer.from('{"version":"1.4.0"}');

    expect(verifyManifestSignature(manifestBytes, '!!!not-base64!!!', publicKeyHex)).toBe(false);
  });

  it('returns false (does not throw) on an empty signature', () => {
    const { publicKeyHex } = generateTestKeypair();
    const manifestBytes = Buffer.from('{"version":"1.4.0"}');

    expect(verifyManifestSignature(manifestBytes, '', publicKeyHex)).toBe(false);
  });

  it("defaults to this repo's published signing public key when none is given", () => {
    // A signature from a random keypair must fail verification against the real,
    // committed public key, proving the default parameter is wired to the real constant
    // and not silently accepting anything.
    const { privateKey } = generateTestKeypair();
    const manifestBytes = Buffer.from('{"version":"1.4.0"}');
    const signatureBase64 = signBytes(manifestBytes, privateKey);

    expect(verifyManifestSignature(manifestBytes, signatureBase64)).toBe(false);
  });
});

describe('publicKeyFromHex', () => {
  it('throws when given fewer than 32 bytes', () => {
    expect(() => publicKeyFromHex('aa')).toThrow(/32-byte/);
  });

  it('throws when given more than 32 bytes', () => {
    expect(() => publicKeyFromHex('aa'.repeat(33))).toThrow(/32-byte/);
  });

  it('builds a usable KeyObject from a valid 32-byte hex string', () => {
    const { publicKeyHex } = generateTestKeypair();
    expect(() => publicKeyFromHex(publicKeyHex)).not.toThrow();
  });
});
