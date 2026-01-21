import fs from 'fs';
import path from 'path';
import os from 'os';
import type { NotecoveConfig } from './types';

const CONFIG_FILENAME = '.notecove';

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
        const config = JSON.parse(content) as NotecoveConfig;
        return { path: configPath, config };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`Invalid ${CONFIG_FILENAME} at ${configPath}: ${message}`);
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
        const config = JSON.parse(content) as NotecoveConfig;
        return { path: homeConfigPath, config };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`Invalid ${CONFIG_FILENAME} at ${homeConfigPath}: ${message}`);
      }
    }
  }

  return null;
}

/**
 * Write .notecove config file to specified directory
 * @param dir Directory to write config to
 * @param config Configuration to write
 * @returns Path to written config file
 */
export function writeNotecoveConfig(dir: string, config: NotecoveConfig): string {
  const configPath = path.join(dir, CONFIG_FILENAME);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8');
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
  2. Run: notecove init --profile <profile-id> --project <project-slug>

To see available profiles:
  notecove profiles
`);
    process.exit(1);
  }

  return result;
}
