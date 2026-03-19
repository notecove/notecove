import fs from 'fs';
import path from 'path';
import os from 'os';
import type { NotecoveConfig, NotecoveConfigFile } from './types';

const CONFIG_FILENAME = '.notecove';

/**
 * Derive projectSlugPrefix from scope for backward compatibility.
 */
function deriveProjectSlugPrefix(config: NotecoveConfigFile): string {
  if (config.scope.projects.mode === 'allowlist' && config.scope.projects.allowedSlugs.length > 0) {
    return config.scope.projects.allowedSlugs[0] ?? '';
  }
  return '';
}

/**
 * Hydrate on-disk config to in-memory config with computed fields.
 */
function hydrateConfig(file: NotecoveConfigFile): NotecoveConfig {
  return {
    ...file,
    projectSlugPrefix: deriveProjectSlugPrefix(file),
  };
}

/**
 * Validate that a parsed config is v2 format.
 * Throws with clear error message for old format.
 */
function validateConfig(parsed: unknown, configPath: string): NotecoveConfigFile {
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error(`Invalid ${CONFIG_FILENAME} at ${configPath}: not a valid config object`);
  }

  const obj = parsed as Record<string, unknown>;

  if (obj['version'] !== 2) {
    throw new Error(
      `Outdated ${CONFIG_FILENAME} at ${configPath}: ` +
        `config version ${typeof obj['version'] === 'number' ? obj['version'] : 1} is no longer supported. ` +
        `Delete the file and re-run: notecove init --profile <profile-id> --tasks-project <project-slug>`
    );
  }

  return parsed as NotecoveConfigFile;
}

/**
 * Search for .notecove config file starting from current directory
 * and walking up the directory tree to the home directory.
 * @returns Config path and parsed content, or null if not found
 */
export function findNotecoveConfig(): { path: string; config: NotecoveConfig } | null {
  let dir = process.cwd();
  const homeDir = os.homedir();
  const root = path.parse(dir).root;

  // Walk up directory tree until we hit root or home
  while (dir !== root && dir !== homeDir) {
    const configPath = path.join(dir, CONFIG_FILENAME);

    if (fs.existsSync(configPath)) {
      try {
        const content = fs.readFileSync(configPath, 'utf-8');
        const parsed: unknown = JSON.parse(content);
        const file = validateConfig(parsed, configPath);
        return { path: configPath, config: hydrateConfig(file) };
      } catch (err) {
        if (err instanceof SyntaxError) {
          throw new Error(`Invalid ${CONFIG_FILENAME} at ${configPath}: ${err.message}`);
        }
        throw err;
      }
    }

    dir = path.dirname(dir);
  }

  // Also check home directory
  const homeConfigPath = path.join(homeDir, CONFIG_FILENAME);
  if (fs.existsSync(homeConfigPath)) {
    // Check if it's a file (not a directory)
    const stats = fs.statSync(homeConfigPath);
    if (stats.isFile()) {
      try {
        const content = fs.readFileSync(homeConfigPath, 'utf-8');
        const parsed: unknown = JSON.parse(content);
        const file = validateConfig(parsed, homeConfigPath);
        return { path: homeConfigPath, config: hydrateConfig(file) };
      } catch (err) {
        if (err instanceof SyntaxError) {
          throw new Error(`Invalid ${CONFIG_FILENAME} at ${homeConfigPath}: ${err.message}`);
        }
        throw err;
      }
    }
  }

  return null;
}

/**
 * Write .notecove config file to specified directory.
 * Only writes the on-disk format (excludes computed fields).
 * @param dir Directory to write config to
 * @param config Configuration to write (on-disk format)
 * @returns Path to written config file
 */
export function writeNotecoveConfig(dir: string, config: NotecoveConfigFile): string {
  const configPath = path.join(dir, CONFIG_FILENAME);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), { encoding: 'utf-8', mode: 0o600 });
  return configPath;
}

/**
 * Get config or exit with helpful error message
 * @returns Config path and content
 */
export function getConfigOrFail(): { path: string; config: NotecoveConfig } {
  const result = findNotecoveConfig();

  if (!result) {
    console.error(`
No .notecove file found in current directory or parent directories.

To set up the CLI:
  1. Make sure Notecove is running
  2. Run: notecove init --profile <profile-id> --tasks-project <project-slug>

To see available profiles:
  notecove profiles
`);
    process.exit(1);
  }

  return result;
}
