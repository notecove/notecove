#!/usr/bin/env node
//
// sign-release-manifest.cjs — Signs a headless release manifest file with the release
// signing private key, printing the base64 ed25519 signature to stdout. If a third
// argument (an ML-DSA private key PEM) is given, also signs with it and prints that
// signature as a second stdout line (the hybrid post-quantum sidecar signature).
// Used by upload-headless-release.sh; see packages/cli/src/headless-install/
// release-signing.ts for the verification side.
//
// Usage: node sign-release-manifest.cjs <manifest-file> <ed25519-private-key-pem-file> [ml-dsa-private-key-pem-file]

const fs = require('fs');
const crypto = require('crypto');

const [, , manifestPath, keyPath, mlDsaKeyPath] = process.argv;
if (!manifestPath || !keyPath) {
  console.error(
    'Usage: sign-release-manifest.cjs <manifest-file> <ed25519-private-key-pem-file> [ml-dsa-private-key-pem-file]'
  );
  process.exit(1);
}

const manifestBytes = fs.readFileSync(manifestPath);

const privateKey = crypto.createPrivateKey(fs.readFileSync(keyPath, 'utf-8'));
const signature = crypto.sign(null, manifestBytes, privateKey);

if (!mlDsaKeyPath) {
  process.stdout.write(signature.toString('base64'));
} else {
  const mlDsaPrivateKey = crypto.createPrivateKey(fs.readFileSync(mlDsaKeyPath, 'utf-8'));
  const mlDsaSignature = crypto.sign(null, manifestBytes, mlDsaPrivateKey);
  process.stdout.write(signature.toString('base64') + '\n' + mlDsaSignature.toString('base64'));
}
