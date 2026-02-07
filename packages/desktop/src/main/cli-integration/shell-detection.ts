/**
 * Shell Detection
 *
 * Detects available shells and their configuration file paths.
 */

import { homedir } from 'os';
import { join } from 'path';
import { existsSync } from 'fs';
import { START_MARKER, END_MARKER } from './shell-config';
import { readFile } from 'fs/promises';

/** Supported shell types */
export enum ShellType {
  Bash = 'bash',
  Zsh = 'zsh',
  Fish = 'fish',
  PowerShell = 'powershell',
}

/** Information about a shell */
export interface ShellInfo {
  /** Shell type */
  type: ShellType;
  /** Path to shell config file, null if not available on platform */
  configPath: string | null;
  /** Whether NoteCove CLI is already installed in this shell */
  installed: boolean;
  /** Whether this shell is available (config path exists or can be created) */
  available: boolean;
}

/**
 * Get the config file path for a shell on a given platform.
 *
 * @param shell - Shell type
 * @param platform - Platform (darwin, linux, win32)
 * @returns Config file path, or null if not available on this platform
 */
export function getShellConfigPath(
  shell: ShellType,
  platform: NodeJS.Platform = process.platform
): string | null {
  const home = homedir();

  switch (shell) {
    case ShellType.Bash:
      if (platform === 'win32') return null;
      return join(home, '.bashrc');

    case ShellType.Zsh:
      if (platform === 'win32') return null;
      return join(home, '.zshrc');

    case ShellType.Fish:
      if (platform === 'win32') return null;
      return join(home, '.config', 'fish', 'config.fish');

    case ShellType.PowerShell:
      if (platform !== 'win32') return null;
      // Windows PowerShell profile location
      // $PROFILE is usually: $HOME\Documents\WindowsPowerShell\Microsoft.PowerShell_profile.ps1
      return join(home, 'Documents', 'WindowsPowerShell', 'Microsoft.PowerShell_profile.ps1');

    default:
      return null;
  }
}

/**
 * Check if a shell config file contains NoteCove CLI integration.
 *
 * @param configPath - Path to shell config file
 * @returns true if CLI is installed
 */
async function isCliInstalled(configPath: string): Promise<boolean> {
  try {
    const content = await readFile(configPath, 'utf-8');
    return content.includes(START_MARKER) && content.includes(END_MARKER);
  } catch {
    return false;
  }
}

/**
 * Get available shells for the current platform.
 * Checks which shell config files exist.
 *
 * @returns Array of available shells with their info
 */
export async function getAvailableShells(): Promise<ShellInfo[]> {
  const platform = process.platform;
  const shells: ShellInfo[] = [];

  // Define shells to check based on platform
  const shellsToCheck: ShellType[] =
    platform === 'win32' ? [ShellType.PowerShell] : [ShellType.Bash, ShellType.Zsh, ShellType.Fish];

  for (const shell of shellsToCheck) {
    const configPath = getShellConfigPath(shell, platform);

    if (configPath === null) {
      // Shell not available on this platform
      continue;
    }

    // Check if config file exists or parent directory exists (can create file)
    const configExists = existsSync(configPath);
    const parentExists = existsSync(join(configPath, '..'));
    const available = configExists || parentExists;

    // Check if CLI is already installed
    const installed = configExists ? await isCliInstalled(configPath) : false;

    shells.push({
      type: shell,
      configPath,
      installed,
      available,
    });
  }

  return shells;
}
