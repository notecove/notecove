/**
 * Node's SEA (Single Executable Application) embedded main script resolves every
 * `require()` call — relative paths AND bare package specifiers alike — through a
 * restricted embedder-only resolver that throws `ERR_UNKNOWN_BUILTIN_MODULE` for
 * anything that isn't a Node builtin or literally embedded in the blob. Native addons
 * (better-sqlite3 for the CLI) can't be embedded in the blob at all — they're compiled
 * .node files on disk next to the binary — so their `require()` calls must be routed
 * through a real, disk-resolving require instead, constructed via
 * `require('node:module').createRequire(process.execPath)`.
 *
 * This runs as a post-bundle text rewrite (not an esbuild plugin) because the rewrite
 * must apply to literal `require("pkg")` call sites in the FINAL bundled output,
 * after esbuild has already resolved everything else and left these specific calls
 * alone (via `--external`).
 *
 * Duplicated from packages/desktop/src/main/headless-sea/patch-native-requires.ts:
 * it's pure build tooling with no runtime dependents, so a cross-package import would
 * only add coupling between two independently-buildable SEA binaries.
 */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function patchNativeRequires(source: string, packages: readonly string[]): string {
  let patched = source;
  for (const pkg of packages) {
    const pattern = new RegExp(`require\\("${escapeRegExp(pkg)}"\\)`, 'g');
    patched = patched.replace(pattern, `__nreq("${pkg}")`);
  }
  const banner = 'const __nreq = require("node:module").createRequire(process.execPath);\n';
  return banner + patched;
}
