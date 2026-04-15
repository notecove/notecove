/**
 * generate-dev-license.ts
 *
 * Generates a signed NoteCove license JWT for development and testing.
 *
 * Usage:
 *   pnpm dev:gen-license [options]
 *
 * Options:
 *   --email <email>        User email for display (default: dev@notecove.app)
 *   --features <list>      Comma-separated feature list (default: bibtex)
 *   --type <type>          one_time | subscription (default: one_time)
 *   --expires-days <n>     Days until expiry; omit for never-expires (one_time default)
 *   --key-file <path>      Path to persist/load the private key JWK (optional)
 *                          If provided and the file exists, the same key is reused.
 *                          If provided and the file doesn't exist, generates a new key
 *                          and saves it. This lets you keep a stable public key embedded
 *                          in the app while generating multiple JWTs.
 *
 * Output:
 *   Prints the signed JWT to stdout.
 *   Prints the public key JWK to stderr (so you can embed it as ENTITLEMENT_PUBLIC_KEY).
 *
 * Example:
 *   pnpm dev:gen-license --email drew@notecove.app --features bibtex --type one_time
 *   pnpm dev:gen-license --expires-days 30 --key-file ~/notecove-dev-key.json
 */

import { generateKeyPair, exportJWK, importJWK, SignJWT } from 'jose';
import { readFileSync, writeFileSync, existsSync } from 'fs';

// ---------------------------------------------------------------------------
// Parse args
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);

function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const email = getArg('--email') ?? 'dev@notecove.app';
const featuresArg = getArg('--features') ?? 'bibtex';
const features = featuresArg.split(',').map((f) => f.trim());
const licenseType = (getArg('--type') ?? 'one_time') as 'one_time' | 'subscription';
const expiresDaysArg = getArg('--expires-days');
const keyFile = getArg('--key-file');

const expiresDays = expiresDaysArg != null ? parseInt(expiresDaysArg, 10) : null;

// ---------------------------------------------------------------------------
// Load or generate key pair
// ---------------------------------------------------------------------------

let privateKey: CryptoKey;
let publicKey: CryptoKey;

if (keyFile && existsSync(keyFile)) {
  const stored = JSON.parse(readFileSync(keyFile, 'utf8')) as {
    privateKey: JsonWebKey;
    publicKey: JsonWebKey;
  };
  privateKey = (await importJWK(stored.privateKey, 'EdDSA')) as CryptoKey;
  publicKey = (await importJWK(stored.publicKey, 'EdDSA')) as CryptoKey;
  process.stderr.write(`[generate-dev-license] Loaded key pair from ${keyFile}\n`);
} else {
  const kp = await generateKeyPair('EdDSA', { crv: 'Ed25519', extractable: true });
  privateKey = kp.privateKey;
  publicKey = kp.publicKey;

  if (keyFile) {
    const stored = {
      privateKey: await exportJWK(privateKey),
      publicKey: await exportJWK(publicKey),
    };
    writeFileSync(keyFile, JSON.stringify(stored, null, 2), 'utf8');
    process.stderr.write(`[generate-dev-license] Saved new key pair to ${keyFile}\n`);
  }
}

const publicKeyJwk = await exportJWK(publicKey);

// ---------------------------------------------------------------------------
// Build and sign the JWT
// ---------------------------------------------------------------------------

const nowSecs = Math.floor(Date.now() / 1000);
const expiresAt = expiresDays != null ? nowSecs + expiresDays * 24 * 60 * 60 : null;

const claims: Record<string, unknown> = {
  sub: `dev-${Date.now()}`,
  email,
  features,
  licenseType,
  issuedAt: nowSecs,
  expiresAt,
};

let builder = new SignJWT(claims)
  .setProtectedHeader({ alg: 'EdDSA', kid: 'notecove-license-v1' })
  .setIssuedAt(nowSecs)
  .setSubject(claims.sub as string);

if (expiresAt != null) {
  builder = builder.setExpirationTime(new Date(expiresAt * 1000));
}

const jwt = await builder.sign(privateKey);

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

// JWT to stdout — pipe to clipboard or paste into License settings
process.stdout.write(jwt + '\n');

// Public key JWK to stderr — copy this into ENTITLEMENT_PUBLIC_KEY
process.stderr.write('\n--- Public Key JWK (embed as ENTITLEMENT_PUBLIC_KEY) ---\n');
process.stderr.write(JSON.stringify(publicKeyJwk, null, 2) + '\n');
process.stderr.write('---\n\n');
process.stderr.write(`License details:\n`);
process.stderr.write(`  Email:    ${email}\n`);
process.stderr.write(`  Features: ${features.join(', ')}\n`);
process.stderr.write(`  Type:     ${licenseType}\n`);
process.stderr.write(
  `  Expires:  ${expiresAt != null ? new Date(expiresAt * 1000).toISOString() : 'never'}\n`
);
