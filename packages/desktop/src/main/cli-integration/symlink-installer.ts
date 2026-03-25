/**
 * Symlink Installer
 *
 * Installs the notecove CLI by creating a symlink in ~/.local/bin.
 * This follows the convention used by tools like pipx, cargo install, and mise.
 * Only used on macOS/Linux — Windows uses the PowerShell shell-config approach.
 */

import { access, constants, lstat, mkdir, readlink, symlink, unlink } from 'fs/promises';
import { dirname } from 'path';

/** Result of an install operation */
export interface SymlinkInstallResult {
  success: boolean;
  alreadyInstalled?: boolean;
  error?: string;
}

/** Result of an uninstall operation */
export interface SymlinkUninstallResult {
  success: boolean;
  wasInstalled?: boolean;
  error?: string;
}

/**
 * Check if a symlink at `symlinkPath` exists and points to `expectedTarget`.
 *
 * Returns false if:
 * - The path does not exist
 * - The path is not a symlink (regular file)
 * - The symlink points to a different target
 */
export async function isSymlinkInstalled(
  symlinkPath: string,
  expectedTarget: string
): Promise<boolean> {
  try {
    const stat = await lstat(symlinkPath);
    if (!stat.isSymbolicLink()) {
      return false;
    }
    const target = await readlink(symlinkPath);
    return target === expectedTarget;
  } catch {
    return false;
  }
}

/**
 * Install the notecove CLI by creating a symlink at `symlinkPath` → `target`.
 *
 * - Creates the parent directory if it does not exist
 * - Overwrites a stale symlink pointing to a different target
 * - Is idempotent if already pointing to the correct target
 * - Fails if `target` does not exist
 */
export async function installSymlink(
  symlinkPath: string,
  target: string
): Promise<SymlinkInstallResult> {
  // Validate that the target exists
  try {
    await access(target, constants.F_OK);
  } catch {
    return {
      success: false,
      error: `Target does not exist: ${target}`,
    };
  }

  // Already correctly installed — idempotent
  if (await isSymlinkInstalled(symlinkPath, target)) {
    return { success: true, alreadyInstalled: true };
  }

  try {
    // Ensure the parent directory exists
    const parentDir = dirname(symlinkPath);
    await mkdir(parentDir, { recursive: true });

    // Remove any existing entry at the symlink path (stale symlink or wrong target)
    try {
      const stat = await lstat(symlinkPath);
      if (stat.isSymbolicLink()) {
        await unlink(symlinkPath);
      }
      // If it's a regular file/dir, leave it — don't silently delete user files
    } catch {
      // Nothing at the path, proceed
    }

    await symlink(target, symlinkPath);
    return { success: true, alreadyInstalled: false };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Remove the notecove symlink at `symlinkPath`.
 *
 * - No-op if the symlink does not exist
 * - Refuses to remove a regular file (not a symlink) to avoid data loss
 */
export async function uninstallSymlink(symlinkPath: string): Promise<SymlinkUninstallResult> {
  try {
    const stat = await lstat(symlinkPath);
    if (!stat.isSymbolicLink()) {
      return {
        success: false,
        error: `Not a symlink: ${symlinkPath}`,
      };
    }
    await unlink(symlinkPath);
    return { success: true, wasInstalled: true };
  } catch (error: unknown) {
    // ENOENT or ENOTDIR — path or a parent does not exist
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { success: true, wasInstalled: false };
    }
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Check whether `~/.local/bin` is present in the given PATH string.
 *
 * @param home - The user's home directory (e.g. from os.homedir())
 * @param pathEnv - The PATH environment variable value
 */
export function isLocalBinInPath(home: string, pathEnv: string): boolean {
  if (!pathEnv) return false;
  const localBin = `${home}/.local/bin`;
  return pathEnv.split(':').some((segment) => segment === localBin);
}
