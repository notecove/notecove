/**
 * CLI Integration Handlers
 *
 * IPC handlers for managing CLI installation.
 *
 * macOS/Linux: installs a wrapper script at ~/.local/bin/notecove that
 * forwards to the bundled notecove shell script. No shell config files are modified.
 *
 * Windows: keeps the existing shell-config approach (modifies PowerShell profile).
 */

import { ipcMain, type IpcMainInvokeEvent, app } from 'electron';
import { join } from 'path';
import { existsSync } from 'fs';
import { homedir } from 'os';
import type { HandlerContext } from './types';
import {
  isWrapperInstalled,
  installWrapper,
  uninstallWrapper,
  isLocalBinInPath,
} from '../../cli-integration/symlink-installer';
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

// =============================================================================
// Shared types
// =============================================================================

interface CliStatus {
  platform: string;
  installed: boolean;
  cliPath: string;
  cliExists: boolean;
  version: string;
  /** macOS/Linux only */
  installPath?: string;
  /** macOS/Linux only */
  localBinInPath?: boolean;
  /** Windows only */
  shells?: ShellInfo[];
}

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

// Windows-only legacy types (kept for compatibility)
interface MultiInstallResult {
  success: boolean;
  results: {
    shell: ShellType;
    success: boolean;
    error?: string;
    backupPath?: string;
  }[];
}

interface MultiUninstallResult {
  success: boolean;
  results: {
    shell: ShellType;
    success: boolean;
    error?: string;
    wasInstalled?: boolean;
  }[];
}

// =============================================================================
// Path helpers
// =============================================================================

/**
 * Check if app.getAppPath() returns dist-electron/main (vs package root).
 */
function isAppPathInDistElectronMain(): boolean {
  const appPath = app.getAppPath();
  return appPath.endsWith('dist-electron/main');
}

/**
 * Get the path to the bundled CLI bundle (cli.cjs).
 */
function getBundledCliPath(): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, 'cli', 'cli.cjs');
  }
  if (isAppPathInDistElectronMain()) {
    return join(app.getAppPath(), '..', '..', '..', 'cli', 'dist-bundle', 'cli.cjs');
  }
  return join(app.getAppPath(), '..', 'cli', 'dist-bundle', 'cli.cjs');
}

/**
 * Get the path to the bundled notecove shell script (the executable wrapper).
 * The wrapper script in ~/.local/bin forwards to this path.
 */
function getBundledNotecoveScriptPath(): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, 'cli', 'notecove');
  }
  if (isAppPathInDistElectronMain()) {
    return join(app.getAppPath(), '..', '..', '..', 'cli', 'dist-bundle', 'notecove');
  }
  return join(app.getAppPath(), '..', 'cli', 'dist-bundle', 'notecove');
}

/**
 * The path where the wrapper script will be written on macOS/Linux.
 */
function getSymlinkPath(): string {
  return join(homedir(), '.local', 'bin', 'notecove');
}

// =============================================================================
// Registration
// =============================================================================

/**
 * Register all CLI integration IPC handlers
 */
export function registerCliIntegrationHandlers(_ctx: HandlerContext): void {
  if (process.platform === 'win32') {
    registerWindowsHandlers();
  } else {
    registerUnixHandlers();
  }
}

/**
 * Unregister all CLI integration IPC handlers
 */
export function unregisterCliIntegrationHandlers(): void {
  ipcMain.removeHandler('cli:getStatus');
  ipcMain.removeHandler('cli:install');
  ipcMain.removeHandler('cli:reinstall');
  ipcMain.removeHandler('cli:uninstall');
  // Windows-only
  ipcMain.removeHandler('cli:getShells');
  ipcMain.removeHandler('cli:getConfig');
}

// =============================================================================
// macOS/Linux — wrapper script approach
// =============================================================================

function registerUnixHandlers(): void {
  ipcMain.handle('cli:getStatus', handleGetStatusUnix());
  ipcMain.handle('cli:install', handleInstallUnix());
  ipcMain.handle('cli:reinstall', handleInstallUnix());
  ipcMain.handle('cli:uninstall', handleUninstallUnix());
}

function handleGetStatusUnix() {
  return async (_event: IpcMainInvokeEvent): Promise<CliStatus> => {
    const symlinkPath = getSymlinkPath();
    const scriptPath = getBundledNotecoveScriptPath();
    const bundledCliPath = getBundledCliPath();

    const cliExists = existsSync(bundledCliPath);
    const installed = await isWrapperInstalled(symlinkPath, scriptPath);
    const home = homedir();
    const localBinInPath = isLocalBinInPath(home, process.env['PATH'] ?? '');
    const version = app.getVersion();

    return {
      platform: process.platform,
      installed,
      cliPath: scriptPath,
      cliExists,
      version,
      installPath: symlinkPath,
      localBinInPath,
    };
  };
}

function handleInstallUnix() {
  return async (_event: IpcMainInvokeEvent): Promise<CliActionResult> => {
    const symlinkPath = getSymlinkPath();
    const scriptPath = getBundledNotecoveScriptPath();
    const result = await installWrapper(symlinkPath, scriptPath);
    return {
      success: result.success,
      ...(result.error ? { error: result.error } : {}),
    };
  };
}

function handleUninstallUnix() {
  return async (_event: IpcMainInvokeEvent): Promise<CliActionResult> => {
    const symlinkPath = getSymlinkPath();
    const result = await uninstallWrapper(symlinkPath);
    return {
      success: result.success,
      ...(result.error ? { error: result.error } : {}),
    };
  };
}

// =============================================================================
// Windows — shell-config approach (unchanged)
// =============================================================================

function registerWindowsHandlers(): void {
  ipcMain.handle('cli:getStatus', handleGetStatusWindows());
  ipcMain.handle('cli:getShells', handleGetShells());
  ipcMain.handle('cli:install', handleInstallWindows());
  ipcMain.handle('cli:uninstall', handleUninstallWindows());
  ipcMain.handle('cli:getConfig', handleGetConfig());
}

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

function handleGetStatusWindows() {
  return async (_event: IpcMainInvokeEvent): Promise<CliStatus> => {
    const shells = await getAvailableShells();
    const cliPath = getCliPathForPlatform(process.platform);
    const bundledPath = getBundledCliPath();
    const cliExists = existsSync(bundledPath);
    const version = app.getVersion();
    const installed = shells.some((s) => s.installed);

    return {
      platform: process.platform,
      installed,
      shells,
      cliPath,
      cliExists,
      version,
    };
  };
}

function handleGetShells() {
  return async (_event: IpcMainInvokeEvent): Promise<ShellInfo[]> => {
    return getAvailableShells();
  };
}

function handleInstallWindows() {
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
      if (result.error) shellResult.error = result.error;
      if (result.backupPath) shellResult.backupPath = result.backupPath;
      results.push(shellResult);
    }

    return {
      success: results.some((r) => r.success),
      results,
    };
  };
}

function handleUninstallWindows() {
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
      if (result.error) shellResult.error = result.error;
      if (result.wasInstalled !== undefined) shellResult.wasInstalled = result.wasInstalled;
      results.push(shellResult);
    }

    return {
      success: results.some((r) => r.success),
      results,
    };
  };
}

function handleGetConfig() {
  return (_event: IpcMainInvokeEvent, shell: ShellType): { config: string; cliPath: string } => {
    const cliPath = getCliPathForPlatform(process.platform);
    const config = generateConfigForShell(shell);
    return { config, cliPath };
  };
}
