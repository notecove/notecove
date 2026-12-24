/**
 * Shell Config Modifier
 *
 * Installs and uninstalls CLI configuration in shell config files.
 */

import { readFile, writeFile, mkdir, copyFile, access, constants } from 'fs/promises';
import { dirname } from 'path';
import { START_MARKER, END_MARKER } from './shell-config';

/** Result of an install operation */
export interface InstallResult {
  /** Whether the operation succeeded */
  success: boolean;
  /** Path to backup file if one was created */
  backupPath?: string;
  /** Whether CLI was already installed (idempotent) */
  alreadyInstalled?: boolean;
  /** Error message if failed */
  error?: string;
}

/** Result of an uninstall operation */
export interface UninstallResult {
  /** Whether the operation succeeded */
  success: boolean;
  /** Path to backup file if one was created */
  backupPath?: string;
  /** Whether CLI was installed before uninstall */
  wasInstalled?: boolean;
  /** Error message if failed */
  error?: string;
}

/**
 * Check if CLI is already installed in a shell config file.
 *
 * @param configPath - Path to shell config file
 * @returns true if CLI config markers are present
 */
export async function isCliInstalled(configPath: string): Promise<boolean> {
  try {
    const content = await readFile(configPath, 'utf-8');
    return content.includes(START_MARKER) && content.includes(END_MARKER);
  } catch {
    return false;
  }
}

/**
 * Create a backup of a file.
 *
 * @param filePath - Path to file to backup
 * @returns Path to backup file
 */
async function createBackup(filePath: string): Promise<string> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${filePath}.notecove-backup-${timestamp}`;
  await copyFile(filePath, backupPath);
  return backupPath;
}

/**
 * Check if a file exists.
 *
 * @param filePath - Path to check
 * @returns true if file exists
 */
async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Install CLI configuration in a shell config file.
 *
 * @param configPath - Path to shell config file
 * @param config - CLI configuration string (with markers)
 * @returns Result of the install operation
 */
export async function installCliConfig(configPath: string, config: string): Promise<InstallResult> {
  try {
    // Check if already installed
    if (await isCliInstalled(configPath)) {
      return {
        success: true,
        alreadyInstalled: true,
      };
    }

    // Ensure parent directory exists
    const parentDir = dirname(configPath);
    await mkdir(parentDir, { recursive: true });

    let existingContent = '';
    let backupPath: string | undefined;

    // Read existing content and create backup if file exists
    if (await fileExists(configPath)) {
      existingContent = await readFile(configPath, 'utf-8');
      backupPath = await createBackup(configPath);
    }

    // Append CLI config (with newline separation)
    const newContent = existingContent
      ? existingContent.endsWith('\n')
        ? existingContent + '\n' + config + '\n'
        : existingContent + '\n\n' + config + '\n'
      : config + '\n';

    await writeFile(configPath, newContent);

    const result: InstallResult = {
      success: true,
      alreadyInstalled: false,
    };
    if (backupPath) {
      result.backupPath = backupPath;
    }
    return result;
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Uninstall CLI configuration from a shell config file.
 *
 * @param configPath - Path to shell config file
 * @returns Result of the uninstall operation
 */
export async function uninstallCliConfig(configPath: string): Promise<UninstallResult> {
  try {
    // Check if file exists
    if (!(await fileExists(configPath))) {
      return {
        success: true,
        wasInstalled: false,
      };
    }

    const content = await readFile(configPath, 'utf-8');

    // Check if CLI is installed
    if (!content.includes(START_MARKER) || !content.includes(END_MARKER)) {
      return {
        success: true,
        wasInstalled: false,
      };
    }

    // Create backup
    const backupPath = await createBackup(configPath);

    // Remove CLI config between markers (including markers)
    // Handle any amount of content between markers
    const markerRegex = new RegExp(
      // Escape special chars in markers
      START_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
        '[\\s\\S]*?' +
        END_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'g'
    );

    let newContent = content.replace(markerRegex, '');

    // Clean up extra blank lines left behind
    newContent = newContent.replace(/\n{3,}/g, '\n\n');
    // Remove leading/trailing extra newlines but keep one trailing newline
    newContent = newContent.trim() + '\n';

    await writeFile(configPath, newContent);

    return {
      success: true,
      backupPath,
      wasInstalled: true,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
