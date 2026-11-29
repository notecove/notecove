import { execFileSync } from 'child_process';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync, statSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { basename, dirname, join } from 'path';

// No bats/shell test framework exists in this repo — Jest + a real bash subprocess via
// execFileSync is the available way to exercise scripts/lib/package-headless-target.sh
// directly (see GH#82).
const repoRoot = join(__dirname, '../../../../..');
const scriptPath = join(repoRoot, 'scripts', 'lib', 'package-headless-target.sh');

// POSIX permission bits don't exist on Windows (chmod only toggles read-only), so skip there
const itPosix = process.platform === 'win32' ? it.skip : it;

describe('package_target (scripts/lib/package-headless-target.sh)', () => {
  let workDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), 'nc-package-target-'));
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  function buildFixtureSrcDir(): string {
    const dir = join(workDir, 'src');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'notecove-headless'), '#!/bin/sh\necho fake-daemon\n');
    chmodSync(join(dir, 'notecove-headless'), 0o600);
    writeFileSync(join(dir, 'notecove'), '#!/bin/sh\necho fake-cli\n');
    chmodSync(join(dir, 'notecove'), 0o600);
    return dir;
  }

  itPosix(
    'chmods both binaries +x before packaging, even when the source dir has them non-executable',
    () => {
      const srcDir = buildFixtureSrcDir();
      const tarballDir = join(workDir, 'tarballs');
      mkdirSync(tarballDir, { recursive: true });

      execFileSync(
        'bash',
        ['-c', `source "${scriptPath}" && package_target linux arm64 "${srcDir}"`],
        {
          env: { ...process.env, TARBALL_DIR: tarballDir, VERSION: '9.9.9' },
        }
      );

      const tarball = join(tarballDir, 'notecove-headless-9.9.9-linux-arm64.tar.gz');
      expect(existsSync(tarball)).toBe(true);

      const extractDir = join(workDir, 'extracted');
      mkdirSync(extractDir, { recursive: true });
      execFileSync('tar', ['-xzf', basename(tarball), '-C', extractDir.replace(/\\/g, '/')], {
        cwd: dirname(tarball),
      });

      const headlessMode = statSync(join(extractDir, 'notecove-headless')).mode & 0o777;
      const cliMode = statSync(join(extractDir, 'notecove')).mode & 0o777;
      expect(headlessMode).toBe(0o755);
      expect(cliMode).toBe(0o755);
    }
  );
});
