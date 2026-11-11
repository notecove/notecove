#!/usr/bin/env node
//
// generate-release-signing-key.cjs — One-time generation of the ed25519 keypair used to
// sign the headless release manifest (see packages/cli/src/headless-install/
// release-signing.ts). Run this once; it is NOT part of the normal release flow.
//
// The printed public key hex should be pasted into release-signing.ts's
// RELEASE_SIGNING_PUBLIC_KEY_HEX constant (it's safe to commit — it only lets people
// verify signatures, not create them). The private key PEM must be saved somewhere
// OUTSIDE this repo (e.g. a password manager, or a file like
// ~/.notecove-release-signing-key.pem with mode 600) and must never be committed.

const crypto = require('crypto');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const pubRaw = publicKey.export({ type: 'spki', format: 'der' }).subarray(12);

console.log('Public key (hex) — paste into release-signing.ts RELEASE_SIGNING_PUBLIC_KEY_HEX:');
console.log(pubRaw.toString('hex'));
console.log();
console.log(
  'Private key (PEM) — save to a SECRET file OUTSIDE this repo (e.g. ' +
    '~/.notecove-release-signing-key.pem, chmod 600), never commit it:'
);
console.log(privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
