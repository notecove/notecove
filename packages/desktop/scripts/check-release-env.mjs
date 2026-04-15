/**
 * check-release-env.mjs
 *
 * Run before any release build to ensure the signing key is wired up.
 * Exits with code 1 (aborting the build) if ENTITLEMENT_PUBLIC_KEY is not set.
 */

if (!process.env.ENTITLEMENT_PUBLIC_KEY) {
  console.error('');
  console.error('ERROR: ENTITLEMENT_PUBLIC_KEY must be set before building a release.');
  console.error('');
  console.error('  1. Generate a key pair (once):');
  console.error('     pnpm license:gen-keypair --out ~/notecove-keys/');
  console.error('');
  console.error('  2. Export the public key:');
  console.error('     export ENTITLEMENT_PUBLIC_KEY=$(cat ~/notecove-keys/notecove-license-public.jwk.json)');
  console.error('');
  console.error('  See LICENSE_TOOLS.md for the full workflow.');
  console.error('');
  process.exit(1);
}

console.log('[check-release-env] ENTITLEMENT_PUBLIC_KEY is set');
