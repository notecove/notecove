/**
 * gen-keypair.ts
 *
 * Generates a new Ed25519 key pair for signing NoteCove license JWTs.
 * This is an internal operator tool — it is NOT bundled into the app.
 *
 * Usage:
 *   pnpm license:gen-keypair [--out <dir>]
 *
 * Options:
 *   --out <dir>    Directory to write key files (default: print to stdout)
 *                  Writes:
 *                    notecove-license-private.jwk.json  (chmod 600 — keep secret)
 *                    notecove-license-public.jwk.json   (embed in app)
 *
 * IMPORTANT: Keep the private key secret. Anyone with it can forge valid licenses.
 * See LICENSE_TOOLS.md at the repo root for the full workflow.
 */

import { generateKeyPair, exportJWK } from 'jose';
import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { resolve, join } from 'path';

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outDir = outIdx !== -1 ? resolve(args[outIdx + 1]!) : null;

void (async () => {
  const { privateKey, publicKey } = await generateKeyPair('EdDSA', {
    crv: 'Ed25519',
    extractable: true,
  });

  const privateJwk = await exportJWK(privateKey);
  const publicJwk = await exportJWK(publicKey);

  const kid = 'notecove-license-v1';
  privateJwk.kid = kid;
  publicJwk.kid = kid;

  if (outDir) {
    if (!existsSync(outDir)) {
      mkdirSync(outDir, { recursive: true });
    }
    const privateFile = join(outDir, 'notecove-license-private.jwk.json');
    const publicFile = join(outDir, 'notecove-license-public.jwk.json');

    writeFileSync(privateFile, JSON.stringify(privateJwk, null, 2) + '\n', { mode: 0o600 });
    writeFileSync(publicFile, JSON.stringify(publicJwk, null, 2) + '\n');

    process.stdout.write(`Key pair written to ${outDir}/\n\n`);
    process.stdout.write(`  Private key (KEEP SECRET): ${privateFile}\n`);
    process.stdout.write(`  Public key (embed in app): ${publicFile}\n\n`);
    process.stdout.write(
      `Set ENTITLEMENT_PUBLIC_KEY=$(cat ${publicFile}) when launching the packaged app.\n`
    );
    process.stdout.write(
      `Sign licenses with: pnpm license:gen-license --private-key ${privateFile} --email <email>\n`
    );
  } else {
    process.stdout.write('=== PRIVATE KEY (keep secret — sign licenses with this) ===\n');
    process.stdout.write(JSON.stringify(privateJwk, null, 2) + '\n\n');
    process.stdout.write('=== PUBLIC KEY (embed in app as ENTITLEMENT_PUBLIC_KEY) ===\n');
    process.stdout.write(JSON.stringify(publicJwk, null, 2) + '\n\n');
    process.stdout.write('Tip: use --out <dir> to write files (private key will be chmod 600).\n');
  }
})();
