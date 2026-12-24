/**
 * Wrapper Script Installer
 *
 * Installs the notecove CLI by writing a small wrapper shell script in
 * ~/.local/bin that forwards to the real bundled CLI. Replaces the previous
 * symlink approach which broke because the bundled script uses $BASH_SOURCE[0]
 * to locate cli.cjs — a symlink resolves to the wrong directory.
 *
 * Only used on macOS/Linux — Windows uses the PowerShell shell-config approach.
 */

import { access, constants, lstat, mkdir, readFile, unlink, writeFile } from 'fs/promises';
import { dirname } from 'path';

/** Marker comment embedded in wrapper scripts so we can identify files we manage. */
export const WRAPPER_MARKER = '# NoteCove CLI wrapper - managed by NoteCove';

/** Result of an install operation */
export interface WrapperInstallResult {
  success: boolean;
  alreadyInstalled?: boolean;
  error?: string;
}

/** Result of an uninstall operation */
export interface WrapperUninstallResult {
  success: boolean;
  wasInstalled?: boolean;
  error?: string;
}

/**
 * Generate the wrapper script content for a given target path.
 */
function generateWrapperScript(target: string): string {
  return `#!/bin/bash\n${WRAPPER_MARKER}\nexec "${target}" "$@"\n`;
}

/**
 * Check if a wrapper script at `wrapperPath` exists and forwards to `expectedTarget`.
 *
 * Returns true only when the file is a regular file (not a symlink), contains
 * our marker comment, and has an exec line pointing to the expected target.
 */
export async function isWrapperInstalled(
  wrapperPath: string,
  expectedTarget: string
): Promise<boolean> {
  try {
    const st = await lstat(wrapperPath);
    if (!st.isFile()) {
      return false;
    }
    const content = await readFile(wrapperPath, 'utf-8');
    return content.includes(WRAPPER_MARKER) && content.includes(`exec "${expectedTarget}"`);
  } catch {
    return false;
  }
}

/**
 * Install the notecove CLI by writing a wrapper script at `wrapperPath`.
 *
 * - Creates the parent directory if it does not exist
 * - Overwrites a stale wrapper (ours) pointing to a different target
 * - Overwrites an old-style symlink (migration from previous approach)
 * - Is idempotent if already pointing to the correct target
 * - Refuses to overwrite a user file that doesn't have our marker
 * - Fails if `target` does not exist
 */
export async function installWrapper(
  wrapperPath: string,
  target: string
): Promise<WrapperInstallResult> {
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
  if (await isWrapperInstalled(wrapperPath, target)) {
    return { success: true, alreadyInstalled: true };
  }

  try {
    // Ensure the parent directory exists
    const parentDir = dirname(wrapperPath);
    await mkdir(parentDir, { recursive: true });

    // Check what currently exists at the path
    try {
      const st = await lstat(wrapperPath);
      if (st.isSymbolicLink()) {
        // Old-style symlink — remove it (migration)
        await unlink(wrapperPath);
      } else if (st.isFile()) {
        // Regular file — only overwrite if it's ours (has marker)
        const content = await readFile(wrapperPath, 'utf-8');
        if (!content.includes(WRAPPER_MARKER)) {
          return {
            success: false,
            error: `Existing file at ${wrapperPath} is not managed by NoteCove. Remove it manually to proceed.`,
          };
        }
        await unlink(wrapperPath);
      }
    } catch {
      // Nothing at the path, proceed
    }

    await writeFile(wrapperPath, generateWrapperScript(target), { mode: 0o755 });
    return { success: true, alreadyInstalled: false };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Remove the notecove wrapper script at `wrapperPath`.
 *
 * - Removes our wrapper script (identified by marker comment)
 * - Removes an old-style symlink (migration)
 * - No-op if nothing exists at the path
 * - Refuses to remove a file that isn't ours (no marker)
 */
export async function uninstallWrapper(wrapperPath: string): Promise<WrapperUninstallResult> {
  try {
    const st = await lstat(wrapperPath);

    if (st.isSymbolicLink()) {
      // Old-style symlink — remove it (migration)
      await unlink(wrapperPath);
      return { success: true, wasInstalled: true };
    }

    if (st.isFile()) {
      const content = await readFile(wrapperPath, 'utf-8');
      if (!content.includes(WRAPPER_MARKER)) {
        return {
          success: false,
          error: `File at ${wrapperPath} is not managed by NoteCove`,
        };
      }
      await unlink(wrapperPath);
      return { success: true, wasInstalled: true };
    }

    // Something else (directory, etc.) — don't touch
    return {
      success: false,
      error: `Unexpected entry at ${wrapperPath}`,
    };
  } catch (error: unknown) {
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
