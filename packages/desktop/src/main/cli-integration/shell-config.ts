/**
 * Shell Config Generation
 *
 * Generates shell configuration snippets for CLI integration.
 * Supports bash/zsh, fish, and PowerShell.
 *
 * Strategy: the `notecove` bash script ships inside the app bundle and handles
 * runtime detection itself (Electron binary first, then Node.js fallback). Shell
 * config only needs to add the CLI directory to PATH so the script is discoverable.
 * Windows PowerShell keeps a function wrapper since bash scripts don't run there.
 */

/** Marker that indicates the start of NoteCove CLI config in shell files */
export const START_MARKER = '# >>> notecove cli >>>';

/** Marker that indicates the end of NoteCove CLI config in shell files */
export const END_MARKER = '# <<< notecove cli <<<';

/**
 * Get the path to cli.cjs for a given platform.
 * Used for status display (e.g. "CLI installed at ...").
 */
export function getCliPathForPlatform(platform: NodeJS.Platform): string {
  switch (platform) {
    case 'darwin':
      return '/Applications/NoteCove.app/Contents/Resources/cli/cli.cjs';
    case 'linux':
      return '/opt/NoteCove/resources/cli/cli.cjs';
    case 'win32':
      return '%LOCALAPPDATA%\\Programs\\NoteCove\\resources\\cli\\cli.cjs';
    default:
      return '/opt/NoteCove/resources/cli/cli.cjs';
  }
}

/**
 * Get the CLI directory for a given platform.
 * This is the directory added to PATH — it contains the `notecove` executable script.
 */
export function getCliDirForPlatform(platform: NodeJS.Platform): string {
  switch (platform) {
    case 'darwin':
      return '/Applications/NoteCove.app/Contents/Resources/cli';
    case 'linux':
      return '/opt/NoteCove/resources/cli';
    case 'win32':
      return '%LOCALAPPDATA%\\Programs\\NoteCove\\resources\\cli';
    default:
      return '/opt/NoteCove/resources/cli';
  }
}

/**
 * Get the path to the NoteCove Electron binary for a given platform.
 * Used with ELECTRON_RUN_AS_NODE=1 to run the CLI without a separate Node.js install.
 */
export function getElectronBinaryPathForPlatform(platform: NodeJS.Platform): string {
  switch (platform) {
    case 'darwin':
      return '/Applications/NoteCove.app/Contents/MacOS/NoteCove';
    case 'linux':
      return '/opt/NoteCove/notecove';
    case 'win32':
      return '%LOCALAPPDATA%\\Programs\\NoteCove\\NoteCove.exe';
    default:
      return '/opt/NoteCove/notecove';
  }
}

/**
 * Generate bash/zsh shell configuration for CLI integration.
 *
 * Adds the CLI directory to PATH. The `notecove` script in that directory
 * handles runtime detection (Electron binary first, then Node.js fallback)
 * without requiring Node.js to be separately installed.
 *
 * @param cliDir - Directory containing the `notecove` executable script
 * @returns Shell configuration string with markers
 */
export function generateBashZshConfig(cliDir: string): string {
  return `${START_MARKER}
# NoteCove CLI - https://notecove.com
export PATH="$PATH:${cliDir}"
${END_MARKER}`;
}

/**
 * Generate fish shell configuration for CLI integration.
 *
 * Uses fish_add_path to add the CLI directory to PATH.
 *
 * @param cliDir - Directory containing the `notecove` executable script
 * @returns Shell configuration string with markers
 */
export function generateFishConfig(cliDir: string): string {
  return `${START_MARKER}
# NoteCove CLI - https://notecove.com
fish_add_path ${cliDir}
${END_MARKER}`;
}

/**
 * Generate PowerShell configuration for CLI integration.
 *
 * Keeps a function wrapper since bash scripts don't run natively in PowerShell.
 * Uses the Electron binary with ELECTRON_RUN_AS_NODE=1 as the primary runtime,
 * falling back to a system node installation.
 *
 * @param cliPath - Path to the CLI bundle (cli.cjs)
 * @param electronBinaryPath - Path to the NoteCove Electron binary
 * @returns Shell configuration string with markers
 */
export function generatePowerShellConfig(cliPath: string, electronBinaryPath: string): string {
  return `${START_MARKER}
# NoteCove CLI - https://notecove.com
function notecove {
  $cliPath = "${cliPath}"
  $electronBin = "${electronBinaryPath}"

  if (Test-Path $electronBin) {
    $env:ELECTRON_RUN_AS_NODE = "1"
    try {
      & $electronBin $cliPath @args
    } finally {
      Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
    }
  } elseif (Get-Command node -ErrorAction SilentlyContinue) {
    & node $cliPath @args
  } else {
    Write-Error "NoteCove CLI: NoteCove app not found and no Node.js available. Install from https://notecove.com"
  }
}
${END_MARKER}`;
}
