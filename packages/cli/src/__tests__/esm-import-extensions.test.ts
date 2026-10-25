/**
 * @notecove/cli ships an ESM build that Node loads directly (the real `notecove` binary, and
 * its own spawned sync-agent subprocess used by e2e tests). Node ESM does not resolve
 * extensionless relative specifiers, so every runtime (non type-only) relative import in the
 * source must spell out `.js`.
 */

import * as fs from 'fs';
import * as path from 'path';

const SRC_ROOT = path.resolve(__dirname, '..');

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

describe('cli ESM imports', () => {
  it('uses explicit file extensions for runtime relative imports', () => {
    const offenders: string[] = [];
    // import/export ... from '<relative>' (type-only forms are erased at build time)
    const re = /^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+'(\.{1,2}\/[^']*)'/gm;

    for (const file of sourceFiles(SRC_ROOT)) {
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(re)) {
        const specifier = match[1] ?? '';
        if (!/\.(js|json|css)$/.test(specifier)) {
          offenders.push(`${path.relative(SRC_ROOT, file)}: ${specifier}`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });
});
