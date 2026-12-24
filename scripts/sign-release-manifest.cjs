#!/usr/bin/env node
//
// sign-release-manifest.cjs — Signs a headless release manifest file with the release
// signing private key, printing the base64 ed25519 signature to stdout.
// Used by upload-headless-release.sh; see packages/cli/src/headless-install/
// release-signing.ts for the verification side.
//
// Usage: node sign-release-manifest.cjs <manifest-file> <private-key-pem-file>

const fs = require('fs');
const crypto = require('crypto');

const [, , manifestPath, keyPath] = process.argv;
if (!manifestPath || !keyPath) {
  console.error('Usage: sign-release-manifest.cjs <manifest-file> <private-key-pem-file>');
  process.exit(1);
}

const privateKey = crypto.createPrivateKey(fs.readFileSync(keyPath, 'utf-8'));
const signature = crypto.sign(null, fs.readFileSync(manifestPath), privateKey);
process.stdout.write(signature.toString('base64'));
