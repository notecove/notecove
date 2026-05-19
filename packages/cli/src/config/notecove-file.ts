import fs from 'fs';
import path from 'path';
import os from 'os';
import { randomBytes } from 'crypto';
import type { NotecoveConfig, NotecoveConfigFile } from './types';

const CONFIG_FILENAME = '.notecove';

let _explicitConfigPath: string | undefined;

/** Override the config file path used by findNotecoveConfig. Intended for the --config CLI option. */
export function setExplicitConfigPath(p: string): void {
  _explicitConfigPath = p;
}

/** Clear the explicit config path override, restoring auto-discovery. */
export function resetExplicitConfigPath(): void {
  _explicitConfigPath = undefined;
}

/** Return the explicit config path if one was set, otherwise undefined. */
export function getExplicitConfigPath(): string | undefined {
  return _explicitConfigPath;
}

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
  // Allow an explicit path override set via --config CLI option (highest priority).
  if (_explicitConfigPath) {
    try {
      const content = fs.readFileSync(_explicitConfigPath, 'utf-8');
      const parsed: unknown = JSON.parse(content);
      const file = validateConfig(parsed, _explicitConfigPath);
      return { path: _explicitConfigPath, config: hydrateConfig(file) };
    } catch (err) {
      if (err instanceof SyntaxError) {
        throw new Error(`Invalid ${CONFIG_FILENAME} at ${_explicitConfigPath}: ${err.message}`, {
          cause: err,
        });
      }
      throw err;
    }
  }

  // Allow an explicit path override (e.g. set via the DXT extension user_config).
  // Guard against Claude Desktop passing the literal placeholder when the user hasn't set the field.
  const explicit = process.env.NOTECOVE_CONFIG_PATH?.trim();
  if (explicit && !explicit.startsWith('${')) {
    try {
      const content = fs.readFileSync(explicit, 'utf-8');
      const parsed: unknown = JSON.parse(content);
      const file = validateConfig(parsed, explicit);
      return { path: explicit, config: hydrateConfig(file) };
    } catch (err) {
      if (err instanceof SyntaxError) {
        throw new Error(`Invalid ${CONFIG_FILENAME} at ${explicit}: ${err.message}`, {
          cause: err,
        });
      }
      throw err;
    }
  }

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
          throw new Error(`Invalid ${CONFIG_FILENAME} at ${configPath}: ${err.message}`, {
            cause: err,
          });
        }
        throw err;
      }
    }

    dir = path.dirname(dir);
  }

  // Check standard config locations (in preference order).
  // ~/.config/notecove/.notecove  — XDG / avoids cluttering home root
  // ~/.notecove                   — legacy / simple default
  const fallbackDirs = [path.join(homeDir, '.config', 'notecove'), homeDir];
  for (const fbDir of fallbackDirs) {
    const fbPath = path.join(fbDir, CONFIG_FILENAME);
    if (fs.existsSync(fbPath)) {
      try {
        const stats = fs.statSync(fbPath);
        if (!stats.isFile()) continue;
        const content = fs.readFileSync(fbPath, 'utf-8');
        const parsed: unknown = JSON.parse(content);
        const file = validateConfig(parsed, fbPath);
        return { path: fbPath, config: hydrateConfig(file) };
      } catch (err) {
        if (err instanceof SyntaxError) {
          throw new Error(`Invalid ${CONFIG_FILENAME} at ${fbPath}: ${err.message}`, {
            cause: err,
          });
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
 * Ensure a mcpSecret exists in the config file, generating one if absent.
 * Writes the updated config to disk and returns the secret.
 */
export function ensureMcpSecret(): string {
  const result = findNotecoveConfig();
  if (!result) {
    throw new Error('No .notecove config found. Run: notecove init');
  }

  if (result.config.mcpSecret) {
    return result.config.mcpSecret;
  }

  const secret = randomBytes(32).toString('hex');
  // Build a clean on-disk config — exclude computed fields from NotecoveConfig
  const onDisk: NotecoveConfigFile = {
    version: result.config.version,
    profileId: result.config.profileId,
    scope: result.config.scope,
    sharedSecret: result.config.sharedSecret,
    instanceId: result.config.instanceId,
    mcpSecret: secret,
  };
  writeNotecoveConfig(path.dirname(result.path), onDisk);
  return secret;
}

/**
 * Get config or exit with helpful error message
 * @returns Config path and content
 */
export function getConfigOrFail(): { path: string; config: NotecoveConfig } {
  const result = findNotecoveConfig();

  if (!result) {
    console.error(`
No .notecove file found. Searched: current directory, parent directories,
~/.config/notecove/.notecove, and ~/.notecove.

To set up the CLI:
  1. Make sure Notecove is running
  2. Run: notecove init --profile <profile-id> --tasks-project <project-slug>
     (run from your project directory, or from ~/.config/notecove/ for a global config)

To see available profiles:
  notecove profiles
`);
    process.exit(1);
  }

  return result;
}
