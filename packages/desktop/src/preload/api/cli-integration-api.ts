/**
 * CLI Integration API
 *
 * Preload API for managing CLI shell integration from the renderer.
 */

import { ipcRenderer } from 'electron';

/** Shell types */
type ShellType = 'bash' | 'zsh' | 'fish' | 'powershell';

/** Shell information */
interface ShellInfo {
  type: ShellType;
  configPath: string | null;
  installed: boolean;
  available: boolean;
}

/** CLI status */
interface CliStatus {
  /** Current platform — 'darwin', 'linux', or 'win32' */
  platform: string;
  installed: boolean;
  cliPath: string;
  cliExists: boolean;
  version: string;
  /** macOS/Linux only: path where symlink is (or will be) created */
  installPath?: string;
  /** macOS/Linux only: whether ~/.local/bin is in PATH */
  localBinInPath?: boolean;
  /** Windows only */
  shells?: ShellInfo[];
}

/** Generic install/uninstall result */
interface CliActionResult {
  success: boolean;
  error?: string;
  /** Windows only */
  results?: {
    shell: ShellType;
    success: boolean;
    error?: string;
    backupPath?: string;
    wasInstalled?: boolean;
  }[];
}

export const cliIntegrationApi = {
  /**
   * Get CLI installation status
   */
  getStatus: (): Promise<CliStatus> => ipcRenderer.invoke('cli:getStatus') as Promise<CliStatus>,

  /**
   * Install the CLI.
   * On macOS/Linux: installs a symlink to ~/.local/bin (no args needed).
   * On Windows: installs into the specified shell config files.
   */
  install: (shells?: ShellType[]): Promise<CliActionResult> =>
    ipcRenderer.invoke('cli:install', shells) as Promise<CliActionResult>,

  /**
   * Uninstall the CLI.
   * On macOS/Linux: removes the symlink from ~/.local/bin (no args needed).
   * On Windows: removes from the specified shell config files.
   */
  uninstall: (shells?: ShellType[]): Promise<CliActionResult> =>
    ipcRenderer.invoke('cli:uninstall', shells) as Promise<CliActionResult>,

  /**
   * Reinstall the CLI (macOS/Linux only).
   * Re-applies the wrapper script even when already installed — installWrapper() is
   * idempotent/self-healing, so this is the same operation as install() but callable
   * regardless of current install state.
   */
  reinstall: (): Promise<CliActionResult> =>
    ipcRenderer.invoke('cli:reinstall') as Promise<CliActionResult>,

  /**
   * Get available shells (Windows only).
   */
  getShells: (): Promise<ShellInfo[]> =>
    ipcRenderer.invoke('cli:getShells') as Promise<ShellInfo[]>,

  /**
   * Get shell config preview (Windows only).
   */
  getConfig: (shell: ShellType): Promise<{ config: string; cliPath: string }> =>
    ipcRenderer.invoke('cli:getConfig', shell) as Promise<{ config: string; cliPath: string }>,
};
