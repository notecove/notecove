/**
 * CLI Integration Handlers
 *
 * IPC handlers for managing CLI shell integration.
 * Allows installing/uninstalling CLI access from shell config files.
 */

import { ipcMain, type IpcMainInvokeEvent, app } from 'electron';
import { join } from 'path';
import { existsSync } from 'fs';
import type { HandlerContext } from './types';
import {
  ShellType,
  ShellInfo,
  getAvailableShells,
  getShellConfigPath,
} from '../../cli-integration/shell-detection';
import {
  generateBashZshConfig,
  generateFishConfig,
  generatePowerShellConfig,
  getCliPathForPlatform,
  getCliDirForPlatform,
  getElectronBinaryPathForPlatform,
} from '../../cli-integration/shell-config';
import {
  installCliConfig,
  uninstallCliConfig,
  type InstallResult,
  type UninstallResult,
} from '../../cli-integration/shell-modifier';

/**
 * CLI status information
 */
export interface CliStatus {
  /** Whether CLI is installed in at least one shell */
  installed: boolean;
  /** Available shells and their installation status */
  shells: ShellInfo[];
  /** Path to CLI bundle */
  cliPath: string;
  /** Whether CLI bundle exists on disk */
  cliExists: boolean;
  /** CLI version */
  version: string;
}

/**
 * Result of installing CLI in multiple shells
 */
export interface MultiInstallResult {
  /** Overall success (true if at least one shell succeeded) */
  success: boolean;
  /** Results per shell */
  results: {
    shell: ShellType;
    success: boolean;
    error?: string;
    backupPath?: string;
  }[];
}

/**
 * Result of uninstalling CLI from multiple shells
 */
export interface MultiUninstallResult {
  /** Overall success (true if at least one shell succeeded) */
  success: boolean;
  /** Results per shell */
  results: {
    shell: ShellType;
    success: boolean;
    error?: string;
    wasInstalled?: boolean;
  }[];
}

/**
 * Check if app.getAppPath() returns dist-electron/main (vs package root).
 * This varies by launch method:
 * - Dev mode (`pnpm dev`): package root
 * - Test with explicit main path: dist-electron/main
 */
function isAppPathInDistElectronMain(): boolean {
  const appPath = app.getAppPath();
  return appPath.endsWith('dist-electron/main');
}

/**
 * Get the path to the bundled CLI
 */
function getBundledCliPath(): string {
  // In production, the CLI is in the app's resources directory
  if (app.isPackaged) {
    return join(process.resourcesPath, 'cli', 'cli.cjs');
  }

  // In development, the CLI is in the sibling cli package
  if (isAppPathInDistElectronMain()) {
    // E2E tests with explicit main path
    // app.getAppPath() = packages/desktop/dist-electron/main, go up 3 levels to packages/
    return join(app.getAppPath(), '..', '..', '..', 'cli', 'dist-bundle', 'cli.cjs');
  } else {
    // Dev mode: app.getAppPath() = packages/desktop, go up 1 level to packages/
    return join(app.getAppPath(), '..', 'cli', 'dist-bundle', 'cli.cjs');
  }
}

/**
 * Generate shell config for a given shell type
 */
function generateConfigForShell(shell: ShellType): string {
  const cliDir = getCliDirForPlatform(process.platform);
  const cliPath = getCliPathForPlatform(process.platform);
  const electronBinaryPath = getElectronBinaryPathForPlatform(process.platform);
  switch (shell) {
    case ShellType.Bash:
    case ShellType.Zsh:
      return generateBashZshConfig(cliDir);
    case ShellType.Fish:
      return generateFishConfig(cliDir);
    case ShellType.PowerShell:
      return generatePowerShellConfig(cliPath, electronBinaryPath);
    default:
      throw new Error(`Unsupported shell: ${shell as string}`);
  }
}

/**
 * Register all CLI integration IPC handlers
 */
export function registerCliIntegrationHandlers(_ctx: HandlerContext): void {
  ipcMain.handle('cli:getStatus', handleGetStatus());
  ipcMain.handle('cli:getShells', handleGetShells());
  ipcMain.handle('cli:install', handleInstall());
  ipcMain.handle('cli:uninstall', handleUninstall());
  ipcMain.handle('cli:getConfig', handleGetConfig());
}

/**
 * Unregister all CLI integration IPC handlers
 */
export function unregisterCliIntegrationHandlers(): void {
  ipcMain.removeHandler('cli:getStatus');
  ipcMain.removeHandler('cli:getShells');
  ipcMain.removeHandler('cli:install');
  ipcMain.removeHandler('cli:uninstall');
  ipcMain.removeHandler('cli:getConfig');
}

// =============================================================================
// Handler Factories
// =============================================================================

/**
 * Get CLI installation status
 */
function handleGetStatus() {
  return async (_event: IpcMainInvokeEvent): Promise<CliStatus> => {
    const shells = await getAvailableShells();
    const cliPath = getCliPathForPlatform(process.platform);
    const bundledPath = getBundledCliPath();

    // Check if bundled CLI exists
    const cliExists = existsSync(bundledPath);

    // Get version from package.json
    const version = app.getVersion();

    // Check if installed in any shell
    const installed = shells.some((s) => s.installed);

    return {
      installed,
      shells,
      cliPath,
      cliExists,
      version,
    };
  };
}

/**
 * Get available shells for CLI installation
 */
function handleGetShells() {
  return async (_event: IpcMainInvokeEvent): Promise<ShellInfo[]> => {
    return getAvailableShells();
  };
}

/**
 * Install CLI in specified shells
 */
function handleInstall() {
  return async (_event: IpcMainInvokeEvent, shells: ShellType[]): Promise<MultiInstallResult> => {
    const results: MultiInstallResult['results'] = [];

    for (const shell of shells) {
      const configPath = getShellConfigPath(shell);

      if (!configPath) {
        results.push({
          shell,
          success: false,
          error: `Shell ${shell} not available on this platform`,
        });
        continue;
      }

      const config = generateConfigForShell(shell);
      const result: InstallResult = await installCliConfig(configPath, config);

      const shellResult: MultiInstallResult['results'][number] = {
        shell,
        success: result.success,
      };
      if (result.error) {
        shellResult.error = result.error;
      }
      if (result.backupPath) {
        shellResult.backupPath = result.backupPath;
      }
      results.push(shellResult);
    }

    return {
      success: results.some((r) => r.success),
      results,
    };
  };
}

/**
 * Uninstall CLI from specified shells
 */
function handleUninstall() {
  return async (_event: IpcMainInvokeEvent, shells: ShellType[]): Promise<MultiUninstallResult> => {
    const results: MultiUninstallResult['results'] = [];

    for (const shell of shells) {
      const configPath = getShellConfigPath(shell);

      if (!configPath) {
        results.push({
          shell,
          success: false,
          error: `Shell ${shell} not available on this platform`,
        });
        continue;
      }

      const result: UninstallResult = await uninstallCliConfig(configPath);

      const shellResult: MultiUninstallResult['results'][number] = {
        shell,
        success: result.success,
      };
      if (result.error) {
        shellResult.error = result.error;
      }
      if (result.wasInstalled !== undefined) {
        shellResult.wasInstalled = result.wasInstalled;
      }
      results.push(shellResult);
    }

    return {
      success: results.some((r) => r.success),
      results,
    };
  };
}

/**
 * Get the shell config that would be installed (for preview)
 */
function handleGetConfig() {
  return (_event: IpcMainInvokeEvent, shell: ShellType): { config: string; cliPath: string } => {
    const cliPath = getCliPathForPlatform(process.platform);
    const config = generateConfigForShell(shell);

    return { config, cliPath };
  };
}
