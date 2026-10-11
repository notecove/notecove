/**
 * Wrapper Script Installer Tests
 *
 * Tests for installing/uninstalling the notecove CLI via a wrapper shell
 * script in ~/.local/bin (replaces the old symlink approach).
 * TDD - written before the implementation.
 */

import { mkdtemp, rm, symlink, mkdir, writeFile, readFile, stat, access } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { itUnixOnly, itWindowsOnly } from '../../__tests__/helpers/platform-it';

import {
  isWrapperInstalled,
  installWrapper,
  uninstallWrapper,
  isLocalBinInPath,
  WRAPPER_MARKER,
} from '../symlink-installer';

describe('wrapper-script-installer', () => {
  let tempDir: string;
  let localBinDir: string;
  let wrapperPath: string;
  let fakeTarget: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'nc-wrapper-test-'));
    localBinDir = join(tempDir, '.local', 'bin');
    wrapperPath = join(localBinDir, 'notecove');
    fakeTarget = join(tempDir, 'notecove-script');
    // Create a fake target script
    await writeFile(fakeTarget, '#!/bin/bash\necho notecove', { mode: 0o755 });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  // ---------------------------------------------------------------------------
  // isWrapperInstalled
  // ---------------------------------------------------------------------------

  describe('isWrapperInstalled', () => {
    it('returns false when file does not exist', async () => {
      const result = await isWrapperInstalled(wrapperPath, fakeTarget);
      expect(result).toBe(false);
    });

    it('returns true when wrapper script exists with correct target', async () => {
      await mkdir(localBinDir, { recursive: true });
      const content = `#!/bin/bash\n${WRAPPER_MARKER}\nexec "${fakeTarget}" "$@"\n`;
      await writeFile(wrapperPath, content, { mode: 0o755 });
      const result = await isWrapperInstalled(wrapperPath, fakeTarget);
      expect(result).toBe(true);
    });

    it('returns false when wrapper script points to a different target', async () => {
      const otherTarget = join(tempDir, 'other-script');
      await mkdir(localBinDir, { recursive: true });
      const content = `#!/bin/bash\n${WRAPPER_MARKER}\nexec "${otherTarget}" "$@"\n`;
      await writeFile(wrapperPath, content, { mode: 0o755 });
      const result = await isWrapperInstalled(wrapperPath, fakeTarget);
      expect(result).toBe(false);
    });

    it('returns false when file exists but has no marker (user file)', async () => {
      await mkdir(localBinDir, { recursive: true });
      await writeFile(wrapperPath, '#!/bin/bash\necho user-installed');
      const result = await isWrapperInstalled(wrapperPath, fakeTarget);
      expect(result).toBe(false);
    });

    it('returns false when path is a symlink (old install)', async () => {
      await mkdir(localBinDir, { recursive: true });
      await symlink(fakeTarget, wrapperPath);
      const result = await isWrapperInstalled(wrapperPath, fakeTarget);
      expect(result).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // installWrapper
  // ---------------------------------------------------------------------------

  describe('installWrapper', () => {
    it('creates the ~/.local/bin directory if it does not exist', async () => {
      const result = await installWrapper(wrapperPath, fakeTarget);
      expect(result.success).toBe(true);
      await expect(access(localBinDir)).resolves.toBeUndefined();
    });

    it('writes a wrapper script with the marker and exec line', async () => {
      const result = await installWrapper(wrapperPath, fakeTarget);
      expect(result.success).toBe(true);
      const content = await readFile(wrapperPath, 'utf-8');
      expect(content).toContain('#!/bin/bash');
      expect(content).toContain(WRAPPER_MARKER);
      expect(content).toContain(`exec "${fakeTarget}" "$@"`);
    });

    itUnixOnly('makes the wrapper script executable', async () => {
      await installWrapper(wrapperPath, fakeTarget);
      const st = await stat(wrapperPath);
      // Check that owner execute bit is set
      expect(st.mode & 0o100).toBeTruthy();
    });

    // Windows has no execute bit (executability comes from the file extension), so the most we can
    // assert there is that the wrapper lands on disk as a regular, readable file.
    itWindowsOnly('writes the wrapper as a regular readable file', async () => {
      const result = await installWrapper(wrapperPath, fakeTarget);
      expect(result.success).toBe(true);
      const st = await stat(wrapperPath);
      expect(st.isFile()).toBe(true);
      expect(await readFile(wrapperPath, 'utf-8')).toContain(WRAPPER_MARKER);
    });

    it('is idempotent — succeeds if wrapper already has correct content', async () => {
      await installWrapper(wrapperPath, fakeTarget);
      const result = await installWrapper(wrapperPath, fakeTarget);
      expect(result.success).toBe(true);
      expect(result.alreadyInstalled).toBe(true);
    });

    it('overwrites a stale wrapper pointing to a different target', async () => {
      const oldTarget = join(tempDir, 'old-notecove');
      await writeFile(oldTarget, '#!/bin/bash\necho old', { mode: 0o755 });
      await mkdir(localBinDir, { recursive: true });
      const oldContent = `#!/bin/bash\n${WRAPPER_MARKER}\nexec "${oldTarget}" "$@"\n`;
      await writeFile(wrapperPath, oldContent, { mode: 0o755 });

      const result = await installWrapper(wrapperPath, fakeTarget);
      expect(result.success).toBe(true);
      expect(result.alreadyInstalled).toBe(false);

      const content = await readFile(wrapperPath, 'utf-8');
      expect(content).toContain(`exec "${fakeTarget}" "$@"`);
      expect(content).not.toContain(oldTarget);
    });

    it('overwrites an old-style symlink (migration)', async () => {
      await mkdir(localBinDir, { recursive: true });
      await symlink(fakeTarget, wrapperPath);

      const result = await installWrapper(wrapperPath, fakeTarget);
      expect(result.success).toBe(true);

      const content = await readFile(wrapperPath, 'utf-8');
      expect(content).toContain(WRAPPER_MARKER);
      expect(content).toContain(`exec "${fakeTarget}" "$@"`);
    });

    it('returns error when target does not exist', async () => {
      const nonExistentTarget = join(tempDir, 'does-not-exist');
      const result = await installWrapper(wrapperPath, nonExistentTarget);
      expect(result.success).toBe(false);
      expect(result.error).toBeTruthy();
    });

    it('does not overwrite a user file without our marker', async () => {
      await mkdir(localBinDir, { recursive: true });
      await writeFile(wrapperPath, '#!/bin/bash\necho user-custom-script');

      const result = await installWrapper(wrapperPath, fakeTarget);
      expect(result.success).toBe(false);
      expect(result.error).toMatch(/existing file/i);

      // User file should be untouched
      const content = await readFile(wrapperPath, 'utf-8');
      expect(content).toContain('user-custom-script');
    });
  });

  // ---------------------------------------------------------------------------
  // uninstallWrapper
  // ---------------------------------------------------------------------------

  describe('uninstallWrapper', () => {
    it('removes an existing wrapper script', async () => {
      await mkdir(localBinDir, { recursive: true });
      const content = `#!/bin/bash\n${WRAPPER_MARKER}\nexec "${fakeTarget}" "$@"\n`;
      await writeFile(wrapperPath, content, { mode: 0o755 });

      const result = await uninstallWrapper(wrapperPath);
      expect(result.success).toBe(true);
      expect(result.wasInstalled).toBe(true);

      await expect(access(wrapperPath)).rejects.toThrow();
    });

    it('removes an old-style symlink (migration)', async () => {
      await mkdir(localBinDir, { recursive: true });
      await symlink(fakeTarget, wrapperPath);

      const result = await uninstallWrapper(wrapperPath);
      expect(result.success).toBe(true);
      expect(result.wasInstalled).toBe(true);

      await expect(access(wrapperPath)).rejects.toThrow();
    });

    it('is a no-op when nothing exists at the path', async () => {
      const result = await uninstallWrapper(wrapperPath);
      expect(result.success).toBe(true);
      expect(result.wasInstalled).toBe(false);
    });

    it('refuses to remove a file without our marker (user file)', async () => {
      await mkdir(localBinDir, { recursive: true });
      await writeFile(wrapperPath, '#!/bin/bash\necho user-installed');

      const result = await uninstallWrapper(wrapperPath);
      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not managed/i);

      // File should still exist
      await expect(access(wrapperPath)).resolves.toBeUndefined();
    });
  });

  // ---------------------------------------------------------------------------
  // isLocalBinInPath (unchanged)
  // ---------------------------------------------------------------------------

  describe('isLocalBinInPath', () => {
    it('returns true when ~/.local/bin is in the PATH string', () => {
      const home = '/home/testuser';
      const pathEnv = `/usr/bin:/usr/local/bin:${home}/.local/bin:/bin`;
      expect(isLocalBinInPath(home, pathEnv)).toBe(true);
    });

    it('returns false when ~/.local/bin is not in the PATH string', () => {
      const home = '/home/testuser';
      const pathEnv = '/usr/bin:/usr/local/bin:/bin';
      expect(isLocalBinInPath(home, pathEnv)).toBe(false);
    });

    it('returns false when PATH is empty', () => {
      expect(isLocalBinInPath('/home/testuser', '')).toBe(false);
    });

    it('handles macOS home directories', () => {
      const home = '/Users/drew';
      const pathEnv = `/usr/bin:${home}/.local/bin:/usr/local/bin`;
      expect(isLocalBinInPath(home, pathEnv)).toBe(true);
    });

    it('returns false when a different user home contains .local/bin', () => {
      const home = '/home/alice';
      const pathEnv = '/usr/bin:/home/bob/.local/bin:/bin';
      expect(isLocalBinInPath(home, pathEnv)).toBe(false);
    });
  });
});
