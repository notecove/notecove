import { patchNativeRequires } from '../patch-native-requires';

describe('patchNativeRequires', () => {
  it('rewrites a literal require() of a listed package to use the real require', () => {
    const input = 'const db = require("better-sqlite3");';
    const output = patchNativeRequires(input, ['better-sqlite3']);
    expect(output).toContain('__nreq("better-sqlite3")');
    expect(output).not.toContain('require("better-sqlite3")');
  });

  it('rewrites every listed package, including scoped names', () => {
    const input = [
      'const a = require("better-sqlite3");',
      'const b = require("@mongodb-js/zstd");',
      'const c = require("sqlite-vec");',
    ].join('\n');
    const output = patchNativeRequires(input, ['better-sqlite3', '@mongodb-js/zstd', 'sqlite-vec']);
    expect(output).toContain('__nreq("better-sqlite3")');
    expect(output).toContain('__nreq("@mongodb-js/zstd")');
    expect(output).toContain('__nreq("sqlite-vec")');
  });

  it('prepends the createRequire banner exactly once', () => {
    const input = 'require("better-sqlite3");';
    const output = patchNativeRequires(input, ['better-sqlite3']);
    const matches = output.match(/createRequire\(process\.execPath\)/g) ?? [];
    expect(matches).toHaveLength(1);
    expect(output.indexOf('__nreq')).toBeLessThan(output.indexOf('better-sqlite3'));
  });

  it('does not touch require() calls for packages not in the list', () => {
    const input = 'const x = require("better-sqlite3");\nconst y = require("sharp");';
    const output = patchNativeRequires(input, ['better-sqlite3']);
    expect(output).toContain('require("sharp")');
    expect(output).not.toContain('__nreq("sharp")');
  });

  it('does not touch a package name that is merely a substring of another require call', () => {
    // "sqlite-vec" must not accidentally rewrite "sqlite-vec-linux-arm64".
    const input = 'require("sqlite-vec-linux-arm64");';
    const output = patchNativeRequires(input, ['sqlite-vec']);
    expect(output).toBe(
      'const __nreq = require("node:module").createRequire(process.execPath);\n' +
        'require("sqlite-vec-linux-arm64");'
    );
  });

  it('is a no-op (other than the banner) when the package list is empty', () => {
    const input = 'require("better-sqlite3");';
    const output = patchNativeRequires(input, []);
    expect(output).toBe(
      'const __nreq = require("node:module").createRequire(process.execPath);\n' + input
    );
  });
});
