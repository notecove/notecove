/**
 * CLI Integration Data Types
 *
 * Extracted from electron.d.ts for reuse across APIs.
 */

/**
 * Shell type
 */
export type ShellType = 'bash' | 'zsh' | 'fish' | 'powershell';

/**
 * Shell info
 */
export interface ShellInfo {
  type: ShellType;
  configPath: string | null;
  installed: boolean;
  available: boolean;
}

/**
 * CLI status
 */
export interface CLIStatus {
  installed: boolean;
  shells: ShellInfo[];
  cliPath: string;
  cliExists: boolean;
  version: string;
}

/**
 * CLI install result
 */
export interface CLIInstallResult {
  success: boolean;
  results: {
    shell: ShellType;
    success: boolean;
    error?: string;
    backupPath?: string;
  }[];
}

/**
 * CLI uninstall result
 */
export interface CLIUninstallResult {
  success: boolean;
  results: {
    shell: ShellType;
    success: boolean;
    error?: string;
    wasInstalled?: boolean;
  }[];
}

/**
 * CLI config
 */
export interface CLIConfig {
  config: string;
  cliPath: string;
}

/**
 * CLI project access
 */
export interface ProjectAccess {
  mode: 'all' | 'allowlist';
  allowedSlugs: string[];
}

/**
 * CLI folder access config
 */
export interface FolderAccessConfig {
  mode: 'all' | 'allowlist';
  allowedFolderIds: string[];
  inheritSubfolders: boolean;
}

/**
 * CLI storage access
 */
export interface StorageAccess {
  mode: 'none' | 'sd-scoped' | 'folder-scoped' | 'all';
  allowedSdIds?: string[];
  folderAccess?: FolderAccessConfig;
}

/**
 * CLI access scope
 */
export interface CLIAccessScope {
  projects: ProjectAccess;
  storage: StorageAccess;
}

/**
 * CLI authorization
 */
export interface CLIAuthorization {
  scope: CLIAccessScope;
  cwd: string;
  sharedSecret: string;
  createdAt: number;
  lastUsedAt: number | null;
}

/**
 * CLI auth request
 */
export interface CLIAuthRequest {
  requestId: string;
  projectSlugPrefix: string;
  cwd: string;
}
