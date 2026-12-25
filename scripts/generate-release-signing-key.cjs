#!/usr/bin/env node
//
// generate-release-signing-key.cjs — One-time generation of the ed25519 + ML-DSA-65
// keypairs used to hybrid-sign the headless release manifest (see
// packages/cli/src/headless-install/release-signing.ts). Run this once; it is NOT part
// of the normal release flow.
//
// The printed public keys should be pasted into release-signing.ts's
// RELEASE_SIGNING_PUBLIC_KEY_HEX and ML_DSA_SIGNING_PUBLIC_KEY_HEX constants (safe to
// commit — they only let people verify signatures, not create them). Both private key
// PEMs must be saved somewhere OUTSIDE this repo (e.g. a password manager, or files like
// ~/.notecove-release-signing-key.pem / ~/.notecove-release-signing-key-mldsa.pem with
// mode 600) and must never be committed.

const crypto = require('crypto');

console.log('=== Ed25519 ===');
const { publicKey: edPublicKey, privateKey: edPrivateKey } = crypto.generateKeyPairSync('ed25519');
// release-signing.ts's publicKeyFromHex expects the raw 32-byte key, so the 12-byte
// SPKI DER prefix is stripped here (ed25519's SPKI encoding is a fixed, well-known prefix).
const edPubRaw = edPublicKey.export({ type: 'spki', format: 'der' }).subarray(12);

console.log('Public key (hex) — paste into release-signing.ts RELEASE_SIGNING_PUBLIC_KEY_HEX:');
console.log(edPubRaw.toString('hex'));
console.log();
console.log(
  'Private key (PEM) — save to a SECRET file OUTSIDE this repo (e.g. ' +
    '~/.notecove-release-signing-key.pem, chmod 600), never commit it:'
);
console.log(edPrivateKey.export({ type: 'pkcs8', format: 'pem' }).toString());

console.log('=== ML-DSA-65 ===');
const { publicKey: mlPublicKey, privateKey: mlPrivateKey } = crypto.generateKeyPairSync('ml-dsa-65');
// Unlike ed25519, release-signing.ts's mlDsaPublicKeyFromHex takes the full SPKI DER
// directly (no prefix-stripping) — there's no pre-existing external format to match, and
// ML-DSA keys are already much larger, so the raw-key trick wouldn't meaningfully help.
const mlPubDer = mlPublicKey.export({ type: 'spki', format: 'der' });

console.log('Public key (hex) — paste into release-signing.ts ML_DSA_SIGNING_PUBLIC_KEY_HEX:');
console.log(mlPubDer.toString('hex'));
console.log();
console.log(
  'Private key (PEM) — save to a SECRET file OUTSIDE this repo (e.g. ' +
    '~/.notecove-release-signing-key-mldsa.pem, chmod 600), never commit it:'
);
console.log(mlPrivateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
