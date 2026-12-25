#!/usr/bin/env node
//
// verify-release-manifest.cjs — Debug tool: independently checks a downloaded release
// manifest's Ed25519 signature and (if given) its ML-DSA sidecar signature, printing
// PASS/FAIL/SKIP for each *separately*. Unlike release-signing.ts's
// verifyManifestSignatureHybrid (what download-release.ts actually uses, and which only
// reports one overall pass/fail), this is for diagnosing which half of a broken release
// upload is bad.
//
// Usage: node verify-release-manifest.cjs <manifest-file> <sig-file> [mldsa-sig-file]
//
// Reads the public keys straight out of release-signing.ts's source (rather than
// duplicating the hex literals here), so this debug tool can never drift out of sync with
// the keys the real verifier actually uses. RELEASE_SIGNING_SOURCE_OVERRIDE points it at a
// different file for testing; it is not meant to be set outside of tests.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const [, , manifestPath, sigPath, mlDsaSigPath] = process.argv;
if (!manifestPath || !sigPath) {
  console.error('Usage: verify-release-manifest.cjs <manifest-file> <sig-file> [mldsa-sig-file]');
  process.exit(1);
}

const releaseSigningPath =
  process.env.RELEASE_SIGNING_SOURCE_OVERRIDE ||
  path.join(__dirname, '../packages/cli/src/headless-install/release-signing.ts');
const releaseSigningSource = fs.readFileSync(releaseSigningPath, 'utf-8');

function extractConst(name) {
  const match = releaseSigningSource.match(new RegExp(`const ${name}\\s*=\\s*\\n?\\s*'([0-9a-f]*)'`));
  if (!match) {
    throw new Error(`Could not find ${name} in ${releaseSigningPath}`);
  }
  return match[1];
}

const ED25519_PUBLIC_KEY_HEX = extractConst('RELEASE_SIGNING_PUBLIC_KEY_HEX');
const ML_DSA_PUBLIC_KEY_HEX = extractConst('ML_DSA_SIGNING_PUBLIC_KEY_HEX');

// SPKI DER wrapper for a raw 32-byte Ed25519 public key (RFC 8410) — matches
// release-signing.ts's ED25519_SPKI_PREFIX.
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function ed25519PublicKeyFromHex(hex) {
  return crypto.createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(hex, 'hex')]),
    format: 'der',
    type: 'spki',
  });
}

function mlDsaPublicKeyFromHex(hex) {
  return crypto.createPublicKey({ key: Buffer.from(hex, 'hex'), format: 'der', type: 'spki' });
}

const manifestBytes = fs.readFileSync(manifestPath);

let overallOk = true;

function checkSignature(label, sigFilePath, publicKey) {
  const sigBase64 = fs.readFileSync(sigFilePath, 'utf-8').trim();
  let signature;
  try {
    signature = Buffer.from(sigBase64, 'base64');
  } catch {
    console.log(`${label}: FAIL (signature file is not valid base64)`);
    overallOk = false;
    return;
  }
  let ok;
  try {
    ok = crypto.verify(null, manifestBytes, publicKey, signature);
  } catch (err) {
    console.log(`${label}: FAIL (${err instanceof Error ? err.message : String(err)})`);
    overallOk = false;
    return;
  }
  console.log(`${label}: ${ok ? 'PASS' : 'FAIL'}`);
  if (!ok) overallOk = false;
}

checkSignature('Ed25519', sigPath, ed25519PublicKeyFromHex(ED25519_PUBLIC_KEY_HEX));

if (mlDsaSigPath) {
  if (!ML_DSA_PUBLIC_KEY_HEX) {
    console.log('ML-DSA: SKIP (ML_DSA_SIGNING_PUBLIC_KEY_HEX is empty — no production key configured yet)');
  } else {
    checkSignature('ML-DSA', mlDsaSigPath, mlDsaPublicKeyFromHex(ML_DSA_PUBLIC_KEY_HEX));
  }
}

process.exit(overallOk ? 0 : 1);
