/**
 * CLI Integration API
 *
 * Preload API for managing CLI shell integration from the renderer.
 */

import { ipcRenderer } from 'electron';

/** Shell types */
export type ShellType = 'bash' | 'zsh' | 'fish' | 'powershell';

/** Shell information */
export interface ShellInfo {
  type: ShellType;
  configPath: string | null;
  installed: boolean;
  available: boolean;
}

/** CLI status */
export interface CliStatus {
  installed: boolean;
  shells: ShellInfo[];
  cliPath: string;
  cliExists: boolean;
  version: string;
}

/** Install result for a single shell */
export interface ShellInstallResult {
  shell: ShellType;
  success: boolean;
  error?: string;
  backupPath?: string;
}

/** Install result for multiple shells */
export interface MultiInstallResult {
  success: boolean;
  results: ShellInstallResult[];
}

/** Uninstall result for a single shell */
export interface ShellUninstallResult {
  shell: ShellType;
  success: boolean;
  error?: string;
  wasInstalled?: boolean;
}

/** Uninstall result for multiple shells */
export interface MultiUninstallResult {
  success: boolean;
  results: ShellUninstallResult[];
}

export const cliIntegrationApi = {
  /**
   * Get CLI installation status
   */
  getStatus: (): Promise<CliStatus> => ipcRenderer.invoke('cli:getStatus') as Promise<CliStatus>,

  /**
   * Get available shells for CLI installation
   */
  getShells: (): Promise<ShellInfo[]> =>
    ipcRenderer.invoke('cli:getShells') as Promise<ShellInfo[]>,

  /**
   * Install CLI in specified shells
   */
  install: (shells: ShellType[]): Promise<MultiInstallResult> =>
    ipcRenderer.invoke('cli:install', shells) as Promise<MultiInstallResult>,

  /**
   * Uninstall CLI from specified shells
   */
  uninstall: (shells: ShellType[]): Promise<MultiUninstallResult> =>
    ipcRenderer.invoke('cli:uninstall', shells) as Promise<MultiUninstallResult>,

  /**
   * Get the shell config that would be installed (for preview)
   */
  getConfig: (shell: ShellType): Promise<{ config: string; cliPath: string }> =>
    ipcRenderer.invoke('cli:getConfig', shell) as Promise<{ config: string; cliPath: string }>,
};
