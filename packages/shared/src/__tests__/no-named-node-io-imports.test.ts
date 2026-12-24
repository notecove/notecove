/**
 * @notecove/shared's top-level barrel (src/index.ts) is imported by browser renderer code
 * (e.g. the desktop profile-picker window) for value exports like feature flags, not just
 * types. Vite's dev server serves that barrel as native ESM with no tree-shaking, so every
 * module it re-exports — including Node-only storage modules — gets evaluated in the
 * renderer, even if nothing from it is actually called.
 *
 * Vite externalizes un-polyfillable Node I/O builtins (fs, fs/promises, child_process, ...)
 * as a Proxy that throws on property access. A named import (`import { cp } from
 * 'fs/promises'`) destructures that property immediately at module-evaluation time, crashing
 * the renderer before React can mount — a blank window with no error shown to the user. A
 * namespace import (`import * as fs from 'fs/promises'`) only touches `fs.cp` when actually
 * called, so it stays inert in a context where it's merely transitively loaded and unused.
 *
 * This enforces the namespace-import convention for these builtins across the package.
 */

import * as fs from 'fs';
import * as path from 'path';

const SRC_ROOT = path.resolve(__dirname, '..');
// Vite's browser externalization Proxy throws on property access for ANY Node builtin it can't
// polyfill, not just fs-like ones — 'path' crashed the renderer the same way once the fs/promises
// import above it was fixed. This list is every builtin a dangerous named import could plausibly
// target, not just the ones observed crashing so far.
const DANGEROUS_BUILTINS = [
  'assert',
  'child_process',
  'cluster',
  'crypto',
  'dgram',
  'dns',
  'fs',
  'fs/promises',
  'http',
  'https',
  'net',
  'os',
  'path',
  'stream',
  'tls',
  'url',
  'util',
  'zlib',
];

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' || entry.name === 'node_modules' ? [] : sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) &&
      !/\.d\.ts$/.test(entry.name) &&
      !/\.test\.tsx?$/.test(entry.name)
      ? [full]
      : [];
  });
}

describe('shared Node I/O imports', () => {
  it('uses namespace imports (not named/destructured) for fs and similar builtins', () => {
    const offenders: string[] = [];
    const re = /^\s*import\s+\{[^}]*\}\s+from\s+'([^']+)'/gm;

    for (const file of sourceFiles(SRC_ROOT)) {
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(re)) {
        const specifier = match[1] ?? '';
        // Strip an optional 'node:' prefix so 'node:child_process' is caught the same as
        // 'child_process' -- Node accepts both forms and either can trigger the Vite proxy.
        const unprefixed = specifier.replace(/^node:/, '');
        if (DANGEROUS_BUILTINS.includes(unprefixed)) {
          offenders.push(`${path.relative(SRC_ROOT, file)}: import { ... } from '${specifier}'`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });
});
