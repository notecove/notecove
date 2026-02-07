/**
 * Shell Config Generation
 *
 * Generates shell configuration snippets for CLI integration.
 * Supports bash/zsh, fish, and PowerShell.
 */

/** Marker that indicates the start of NoteCove CLI config in shell files */
export const START_MARKER = '# >>> notecove cli >>>';

/** Marker that indicates the end of NoteCove CLI config in shell files */
export const END_MARKER = '# <<< notecove cli <<<';

/**
 * Get the CLI path for a given platform.
 * These are the default installation locations.
 * The CLI is bundled as cli.cjs in the app's resources/cli directory.
 */
export function getCliPathForPlatform(platform: NodeJS.Platform): string {
  switch (platform) {
    case 'darwin':
      return '/Applications/NoteCove.app/Contents/Resources/cli/cli.cjs';
    case 'linux':
      // Default for deb/rpm packages
      return '/opt/NoteCove/resources/cli/cli.cjs';
    case 'win32':
      // %LOCALAPPDATA%\Programs\NoteCove\resources\cli\cli.cjs
      return '%LOCALAPPDATA%\\Programs\\NoteCove\\resources\\cli\\cli.cjs';
    default:
      // Fallback to Linux path
      return '/opt/NoteCove/resources/cli/cli.cjs';
  }
}

/**
 * Generate bash/zsh shell configuration for CLI integration.
 *
 * @param cliPath - Path to the CLI bundle (cli.cjs)
 * @returns Shell configuration string with markers
 */
export function generateBashZshConfig(cliPath: string): string {
  return `${START_MARKER}
# NoteCove CLI - https://notecove.com
notecove() {
  local cli_path="${cliPath}"

  if ! command -v node &> /dev/null; then
    echo "NoteCove CLI requires Node.js. Please install Node.js first." >&2
    return 1
  fi

  if [[ -f "$cli_path" ]]; then
    node "$cli_path" "$@"
  else
    echo "NoteCove CLI not found. Is NoteCove installed?" >&2
    return 1
  fi
}
${END_MARKER}`;
}

/**
 * Generate fish shell configuration for CLI integration.
 *
 * @param cliPath - Path to the CLI bundle (cli.cjs)
 * @returns Shell configuration string with markers
 */
export function generateFishConfig(cliPath: string): string {
  return `${START_MARKER}
# NoteCove CLI - https://notecove.com
function notecove
  set -l cli_path "${cliPath}"

  if not command -v node > /dev/null
    echo "NoteCove CLI requires Node.js. Please install Node.js first." >&2
    return 1
  end

  if test -f $cli_path
    node $cli_path $argv
  else
    echo "NoteCove CLI not found. Is NoteCove installed?" >&2
    return 1
  end
end
${END_MARKER}`;
}

/**
 * Generate PowerShell configuration for CLI integration.
 *
 * @param cliPath - Path to the CLI binary (Windows path)
 * @returns Shell configuration string with markers
 */
export function generatePowerShellConfig(cliPath: string): string {
  return `${START_MARKER}
# NoteCove CLI - https://notecove.com
function notecove {
  $cliPath = "${cliPath}"

  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "NoteCove CLI requires Node.js. Please install Node.js first."
    return
  }

  if (Test-Path $cliPath) {
    & node $cliPath @args
  } else {
    Write-Error "NoteCove CLI not found. Is NoteCove installed?"
  }
}
${END_MARKER}`;
}
