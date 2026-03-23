/**
 * CLI Integration Module
 *
 * Handles shell integration for the NoteCove CLI.
 * Allows users to install/uninstall CLI access from their shell config.
 */

// Shell config generation
export {
  START_MARKER,
  END_MARKER,
  getCliPathForPlatform,
  getCliDirForPlatform,
  getElectronBinaryPathForPlatform,
  generateBashZshConfig,
  generateFishConfig,
  generatePowerShellConfig,
} from './shell-config';

// Shell detection
export { ShellType, getShellConfigPath, getAvailableShells } from './shell-detection';
export type { ShellInfo } from './shell-detection';

// Shell modification
export { isCliInstalled, installCliConfig, uninstallCliConfig } from './shell-modifier';
export type { InstallResult, UninstallResult } from './shell-modifier';
