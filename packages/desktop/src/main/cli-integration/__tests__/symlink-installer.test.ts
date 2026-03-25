/**
 * Symlink Installer Tests
 *
 * Tests for installing/uninstalling the notecove CLI via a symlink
 * in ~/.local/bin. TDD - written before the implementation.
 */

import { mkdtemp, rm, symlink, mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';

// We'll test the module by overriding the localBinDir and symlinkPath via
// injected paths (the module exports testable functions that accept paths).
import {
  isSymlinkInstalled,
  installSymlink,
  uninstallSymlink,
  isLocalBinInPath,
} from '../symlink-installer';

describe('symlink-installer', () => {
  let tempDir: string;
  let localBinDir: string;
  let symlinkPath: string;
  let fakeTarget: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'nc-symlink-test-'));
    localBinDir = join(tempDir, '.local', 'bin');
    symlinkPath = join(localBinDir, 'notecove');
    fakeTarget = join(tempDir, 'notecove-script');
    // Create a fake target script
    await writeFile(fakeTarget, '#!/bin/bash\necho notecove', { mode: 0o755 });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  // ---------------------------------------------------------------------------
  // isSymlinkInstalled
  // ---------------------------------------------------------------------------

  describe('isSymlinkInstalled', () => {
    it('returns false when symlink does not exist', async () => {
      const result = await isSymlinkInstalled(symlinkPath, fakeTarget);
      expect(result).toBe(false);
    });

    it('returns true when symlink exists and points to the correct target', async () => {
      await mkdir(localBinDir, { recursive: true });
      await symlink(fakeTarget, symlinkPath);
      const result = await isSymlinkInstalled(symlinkPath, fakeTarget);
      expect(result).toBe(true);
    });

    it('returns false when symlink points to a different target (stale)', async () => {
      const otherTarget = join(tempDir, 'other-script');
      await writeFile(otherTarget, '#!/bin/bash\necho other');
      await mkdir(localBinDir, { recursive: true });
      await symlink(otherTarget, symlinkPath);
      const result = await isSymlinkInstalled(symlinkPath, fakeTarget);
      expect(result).toBe(false);
    });

    it('returns false when path exists as a regular file (not a symlink)', async () => {
      await mkdir(localBinDir, { recursive: true });
      await writeFile(symlinkPath, '#!/bin/bash\necho notecove');
      const result = await isSymlinkInstalled(symlinkPath, fakeTarget);
      expect(result).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // installSymlink
  // ---------------------------------------------------------------------------

  describe('installSymlink', () => {
    it('creates the ~/.local/bin directory if it does not exist', async () => {
      const result = await installSymlink(symlinkPath, fakeTarget);
      expect(result.success).toBe(true);
      // Directory should now exist
      const { access } = await import('fs/promises');
      await expect(access(localBinDir)).resolves.toBeUndefined();
    });

    it('creates a symlink pointing to the target', async () => {
      const result = await installSymlink(symlinkPath, fakeTarget);
      expect(result.success).toBe(true);
      const { readlink } = await import('fs/promises');
      const linkTarget = await readlink(symlinkPath);
      expect(linkTarget).toBe(fakeTarget);
    });

    it('is idempotent — succeeds if symlink already points to correct target', async () => {
      await installSymlink(symlinkPath, fakeTarget);
      const result = await installSymlink(symlinkPath, fakeTarget);
      expect(result.success).toBe(true);
      expect(result.alreadyInstalled).toBe(true);
    });

    it('overwrites a stale symlink pointing to a different target', async () => {
      const oldTarget = join(tempDir, 'old-notecove');
      await writeFile(oldTarget, '#!/bin/bash\necho old');
      await mkdir(localBinDir, { recursive: true });
      await symlink(oldTarget, symlinkPath);

      const result = await installSymlink(symlinkPath, fakeTarget);
      expect(result.success).toBe(true);

      const { readlink } = await import('fs/promises');
      const linkTarget = await readlink(symlinkPath);
      expect(linkTarget).toBe(fakeTarget);
    });

    it('returns error when target does not exist', async () => {
      const nonExistentTarget = join(tempDir, 'does-not-exist');
      const result = await installSymlink(symlinkPath, nonExistentTarget);
      expect(result.success).toBe(false);
      expect(result.error).toBeTruthy();
    });
  });

  // ---------------------------------------------------------------------------
  // uninstallSymlink
  // ---------------------------------------------------------------------------

  describe('uninstallSymlink', () => {
    it('removes an existing symlink', async () => {
      await mkdir(localBinDir, { recursive: true });
      await symlink(fakeTarget, symlinkPath);

      const result = await uninstallSymlink(symlinkPath);
      expect(result.success).toBe(true);
      expect(result.wasInstalled).toBe(true);

      const { access } = await import('fs/promises');
      await expect(access(symlinkPath)).rejects.toThrow();
    });

    it('is a no-op when symlink does not exist', async () => {
      const result = await uninstallSymlink(symlinkPath);
      expect(result.success).toBe(true);
      expect(result.wasInstalled).toBe(false);
    });

    it('does not remove a regular file at the symlink path', async () => {
      await mkdir(localBinDir, { recursive: true });
      await writeFile(symlinkPath, '#!/bin/bash\necho user-installed');

      const result = await uninstallSymlink(symlinkPath);
      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not a symlink/i);

      // File should still exist
      const { access } = await import('fs/promises');
      await expect(access(symlinkPath)).resolves.toBeUndefined();
    });
  });

  // ---------------------------------------------------------------------------
  // isLocalBinInPath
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
