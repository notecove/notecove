import { execFileSync } from 'child_process';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync, statSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { basename, dirname, join } from 'path';

import { packageHeadlessRelease } from '../package-release';

// POSIX permission bits don't exist on Windows (chmod only toggles read-only), so skip there
const itPosix = process.platform === 'win32' ? it.skip : it;

describe('packageHeadlessRelease', () => {
  let workDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), 'nc-package-release-'));
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  function buildFixtureDir(): string {
    const dir = join(workDir, 'linux-x64');
    mkdirSync(join(dir, 'node_modules', 'better-sqlite3'), { recursive: true });
    writeFileSync(join(dir, 'notecove-headless'), '#!/bin/sh\necho fake-daemon\n');
    chmodSync(join(dir, 'notecove-headless'), 0o755);
    writeFileSync(join(dir, 'notecove'), '#!/bin/sh\necho fake-cli\n');
    chmodSync(join(dir, 'notecove'), 0o755);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@notecove/desktop' }));
    writeFileSync(
      join(dir, 'node_modules', 'better-sqlite3', 'binding.node'),
      'not-really-a-binary'
    );
    return dir;
  }

  it('produces a tarball at the requested path', async () => {
    const dir = buildFixtureDir();
    const outTarball = join(workDir, 'out.tar.gz');

    await packageHeadlessRelease(dir, outTarball);

    expect(existsSync(outTarball)).toBe(true);
    expect(statSync(outTarball).size).toBeGreaterThan(0);
  });

  it('lists tarball entries with paths relative to the release dir root, no absolute paths', async () => {
    const dir = buildFixtureDir();
    const outTarball = join(workDir, 'out.tar.gz');

    await packageHeadlessRelease(dir, outTarball);

    const listing = execFileSync('tar', ['-tzf', basename(outTarball)], {
      cwd: dirname(outTarball),
      encoding: 'utf-8',
    })
      .split('\n')
      .filter(Boolean)
      .map((entry) => entry.replace(/^\.\//, ''));

    expect(listing).toContain('notecove-headless');
    expect(listing).toContain('notecove');
    expect(listing).toContain('package.json');
    expect(listing).toContain('node_modules/better-sqlite3/binding.node');
    for (const entry of listing) {
      expect(entry.startsWith('/')).toBe(false);
      expect(entry).not.toContain(workDir);
    }
  });

  itPosix('preserves the executable bit on the binaries through extraction', async () => {
    const dir = buildFixtureDir();
    const outTarball = join(workDir, 'out.tar.gz');

    await packageHeadlessRelease(dir, outTarball);

    const extractDir = join(workDir, 'extracted');
    mkdirSync(extractDir, { recursive: true });
    execFileSync('tar', ['-xzf', basename(outTarball), '-C', extractDir.replace(/\\/g, '/')], {
      cwd: dirname(outTarball),
    });

    const headlessMode = statSync(join(extractDir, 'notecove-headless')).mode;
    expect(headlessMode & 0o111).not.toBe(0);
    const cliMode = statSync(join(extractDir, 'notecove')).mode;
    expect(cliMode & 0o111).not.toBe(0);
  });

  itPosix(
    'forces both binaries to 0755 even when the source dir has them non-executable (GH#82: a build-on-demand release dir can arrive with a corrupted mode)',
    async () => {
      const dir = buildFixtureDir();
      chmodSync(join(dir, 'notecove-headless'), 0o600);
      chmodSync(join(dir, 'notecove'), 0o600);
      const outTarball = join(workDir, 'out.tar.gz');

      await packageHeadlessRelease(dir, outTarball);

      const extractDir = join(workDir, 'extracted-defensive-chmod');
      mkdirSync(extractDir, { recursive: true });
      execFileSync('tar', ['-xzf', basename(outTarball), '-C', extractDir.replace(/\\/g, '/')], {
        cwd: dirname(outTarball),
      });

      expect(statSync(join(extractDir, 'notecove-headless')).mode & 0o777).toBe(0o755);
      expect(statSync(join(extractDir, 'notecove')).mode & 0o777).toBe(0o755);
    }
  );

  it('rejects a release dir that does not exist', async () => {
    const outTarball = join(workDir, 'out.tar.gz');
    await expect(
      packageHeadlessRelease(join(workDir, 'does-not-exist'), outTarball)
    ).rejects.toThrow(/does not exist/i);
  });
});
