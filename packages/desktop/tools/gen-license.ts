/**
 * gen-license.ts
 *
 * Signs a NoteCove license JWT using an existing Ed25519 private key.
 * This is an internal operator tool — it is NOT bundled into the app.
 *
 * Usage:
 *   pnpm license:gen-license --private-key <path> [options]
 *
 * Options:
 *   --private-key <path>   Path to private key JWK JSON (required)
 *   --email <email>        Licensee email (default: user@example.com)
 *   --features <list>      Comma-separated feature IDs (default: bibtex)
 *   --type <type>          one_time | subscription (default: one_time)
 *   --expires-days <n>     Days until expiry; omit for perpetual license
 *
 * Output:
 *   Signed JWT → stdout (pipe to clipboard or paste into License settings)
 *   License details → stderr
 *
 * See LICENSE_TOOLS.md at the repo root for the full workflow.
 */

import { importJWK, SignJWT } from 'jose';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// ---------------------------------------------------------------------------
// Parse args
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);

function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const privateKeyPath = getArg('--private-key');
if (!privateKeyPath) {
  process.stderr.write('Error: --private-key <path> is required\n');
  process.exit(1);
}

const email = getArg('--email') ?? 'user@example.com';
const featuresArg = getArg('--features') ?? 'bibtex';
const features = featuresArg.split(',').map((f) => f.trim());
const licenseType = getArg('--type') ?? 'one_time';
const expiresDaysArg = getArg('--expires-days');
const expiresDays = expiresDaysArg != null ? parseInt(expiresDaysArg, 10) : null;

// ---------------------------------------------------------------------------
// Load private key
// ---------------------------------------------------------------------------

void (async () => {
  const keyPath = resolve(privateKeyPath);
  const privateJwk = JSON.parse(readFileSync(keyPath, 'utf8')) as {
    kid?: string;
    [key: string]: unknown;
  };
  const privateKey = await importJWK(privateJwk as Parameters<typeof importJWK>[0], 'EdDSA');

  // ---------------------------------------------------------------------------
  // Build and sign JWT
  // ---------------------------------------------------------------------------

  const nowSecs = Math.floor(Date.now() / 1000);
  const expiresAt = expiresDays != null ? nowSecs + expiresDays * 24 * 60 * 60 : null;
  const kid = privateJwk.kid ?? 'notecove-license-v1';

  const claims: Record<string, unknown> = {
    sub: `${email}-${Date.now()}`,
    email,
    features,
    licenseType,
    issuedAt: nowSecs,
    expiresAt,
  };

  let builder = new SignJWT(claims)
    .setProtectedHeader({ alg: 'EdDSA', kid })
    .setIssuedAt(nowSecs)
    .setSubject(claims.sub as string);

  if (expiresAt != null) {
    builder = builder.setExpirationTime(new Date(expiresAt * 1000));
  }

  const jwt = await builder.sign(privateKey);

  // ---------------------------------------------------------------------------
  // Output
  // ---------------------------------------------------------------------------

  process.stdout.write(jwt + '\n');

  process.stderr.write('\nLicense details:\n');
  process.stderr.write(`  Email:    ${email}\n`);
  process.stderr.write(`  Features: ${features.join(', ')}\n`);
  process.stderr.write(`  Type:     ${licenseType}\n`);
  process.stderr.write(
    `  Expires:  ${expiresAt != null ? new Date(expiresAt * 1000).toISOString() : 'never'}\n`
  );
})();
