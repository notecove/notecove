import { generateKeyPairSync, sign, verify } from 'crypto';

// Guards the Node-version bump in package.json's engines.node (>=24.6.0): ML-DSA
// (Dilithium, the NIST PQC signature standard) is only available natively via Node's
// `crypto` module on OpenSSL 3.5+, which Node ships starting at 24.6.0. Phase 3's hybrid
// Ed25519+ML-DSA release-manifest signing depends on this being present with zero extra
// npm/native dependencies; this test fails loudly (rather than Phase 3's tests failing
// confusingly) if that assumption ever stops holding for the Node version actually running.
describe('Node ML-DSA capability', () => {
  it('generates an ml-dsa-65 keypair and signs/verifies with it natively', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ml-dsa-65');
    const message = Buffer.from('post-quantum migration guard test');

    const signature = sign(null, message, privateKey);
    expect(verify(null, message, publicKey, signature)).toBe(true);
  });

  it('rejects a signature that does not match the message', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ml-dsa-65');
    const signature = sign(null, Buffer.from('original message'), privateKey);

    expect(verify(null, Buffer.from('tampered message'), publicKey, signature)).toBe(false);
  });
});
