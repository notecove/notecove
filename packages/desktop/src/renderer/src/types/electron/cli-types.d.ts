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
 * CLI authorization
 */
export interface CLIAuthorization {
  projectSlugPrefix: string;
  cwd: string;
  sharedSecret: string;
  createdAt: number;
  allowedFolders?: string[];
}

/**
 * CLI auth request
 */
export interface CLIAuthRequest {
  requestId: string;
  projectSlugPrefix: string;
  cwd: string;
}
