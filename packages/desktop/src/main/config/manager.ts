/**
 * Configuration Manager
 *
 * Manages application configuration stored outside the database.
 * This is needed for settings like database path that can't be stored
 * in the database itself.
 */

// Not a top-level value import: see cli-server.ts's import-comment for why a top-level
// `import ... from 'electron'` crashes the packaged headless daemon at module load. The
// headless daemon always passes an explicit configPath to the constructor, so `app` is
// only ever needed by the two fallback call sites below, which it never reaches.
import { promises as fs } from 'fs';
import { join, dirname } from 'path';
import {
  FeatureFlag,
  FeatureFlagConfig,
  DEFAULT_FEATURE_FLAGS,
  isValidFeatureFlag,
} from '@notecove/shared';
import type { RemoteInstallRecord } from '../remote-install-registry';

export interface AppConfig {
  databasePath?: string;
  featureFlags?: Partial<FeatureFlagConfig>;
  acceptedTermsVersion?: string; // Version of legal terms user has accepted (e.g., "1.0.0")
  lastSeenVersion?: string; // Last app version the user has seen the What's New dialog for
  /** Per-SD cloud sync warning dismissal timestamps (sdId -> ms epoch). Used to suppress re-showing for 7 days. */
  cloudSyncWarnings?: Record<string, number>;
  /** Known remote CLI/headless installs, managed via remote-install-registry.ts's pure helpers. */
  remoteInstalls?: RemoteInstallRecord[];
  /** Per-registry-entry "Remind Me Later" snooze timestamps (entry id -> ms epoch). Used to suppress re-nagging for 24 hours. */
  remoteInstallUpgradeSnoozes?: Record<string, number>;
  /** File size threshold (MB) above which a warning is shown when inserting attachments. Default: 50 */
  fileSizeWarnMB?: number;
  /** Hard file size limit (MB); attachments larger than this are rejected. Default: 500 */
  fileSizeMaxMB?: number;
}

export const FILE_SIZE_DEFAULTS = {
  warnMB: 50,
  maxMB: 500,
} as const;

export class ConfigManager {
  private configPath: string;
  private config: AppConfig | null = null;

  constructor(configPath?: string) {
    // Use provided path or default to userData/config.json
    if (configPath) {
      this.configPath = configPath;
    } else {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
      const { app } = require('electron') as typeof import('electron');
      this.configPath = join(app.getPath('userData'), 'config.json');
    }
  }

  /**
   * Load configuration from disk
   */
  async load(): Promise<AppConfig> {
    if (this.config) {
      return this.config;
    }

    try {
      const data = await fs.readFile(this.configPath, 'utf-8');
      this.config = JSON.parse(data) as AppConfig;
      return this.config;
    } catch (error) {
      // Config file doesn't exist or is invalid, return defaults
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.config = {};
        return this.config;
      }
      throw error;
    }
  }

  /**
   * Save configuration to disk
   */
  async save(config: AppConfig): Promise<void> {
    this.config = config;

    // Ensure directory exists
    const dir = dirname(this.configPath);
    await fs.mkdir(dir, { recursive: true });

    // Write config with pretty formatting
    await fs.writeFile(this.configPath, JSON.stringify(config, null, 2), 'utf-8');
  }

  /**
   * Get a specific config value
   */
  async get<K extends keyof AppConfig>(key: K): Promise<AppConfig[K] | undefined> {
    const config = await this.load();
    return config[key];
  }

  /**
   * Set a specific config value
   */
  async set<K extends keyof AppConfig>(key: K, value: AppConfig[K]): Promise<void> {
    const config = await this.load();
    config[key] = value;
    await this.save(config);
  }

  /**
   * Get the database path from config, or return default
   */
  async getDatabasePath(): Promise<string> {
    const customPath = await this.get('databasePath');
    if (customPath) {
      return customPath;
    }
    // Default path
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
    const { app } = require('electron') as typeof import('electron');
    return join(app.getPath('userData'), 'notecove.db');
  }

  /**
   * Set the database path in config
   */
  async setDatabasePath(path: string): Promise<void> {
    await this.set('databasePath', path);
  }

  /**
   * Get all feature flags with defaults applied
   */
  async getFeatureFlags(): Promise<FeatureFlagConfig> {
    const config = await this.load();
    return { ...DEFAULT_FEATURE_FLAGS, ...config.featureFlags } as FeatureFlagConfig;
  }

  /**
   * Get a specific feature flag value
   */
  async getFeatureFlag(flag: FeatureFlag): Promise<boolean> {
    const flags = await this.getFeatureFlags();
    return (flags as Record<string, boolean>)[flag as unknown as string] ?? false;
  }

  /**
   * Set a specific feature flag value
   */
  async setFeatureFlag(flag: FeatureFlag, enabled: boolean): Promise<void> {
    if (!isValidFeatureFlag(flag as unknown as string)) {
      throw new Error(`Invalid feature flag: ${String(flag)}`);
    }
    const config = await this.load();
    config.featureFlags = {
      ...config.featureFlags,
      [flag as unknown as string]: enabled,
    };
    await this.save(config);
  }

  /**
   * Set multiple feature flags at once
   */
  async setFeatureFlags(flags: Partial<FeatureFlagConfig>): Promise<void> {
    const config = await this.load();
    config.featureFlags = { ...config.featureFlags, ...flags };
    await this.save(config);
  }

  /**
   * Get file size settings with defaults applied
   */
  async getFileSizeSettings(): Promise<{ warnMB: number; maxMB: number }> {
    const config = await this.load();
    return {
      warnMB: config.fileSizeWarnMB ?? FILE_SIZE_DEFAULTS.warnMB,
      maxMB: config.fileSizeMaxMB ?? FILE_SIZE_DEFAULTS.maxMB,
    };
  }

  /**
   * Update file size settings (partial update — omitted fields retain their current value)
   */
  async setFileSizeSettings(settings: { warnMB?: number; maxMB?: number }): Promise<void> {
    const config = await this.load();
    if (settings.warnMB !== undefined) config.fileSizeWarnMB = settings.warnMB;
    if (settings.maxMB !== undefined) config.fileSizeMaxMB = settings.maxMB;
    await this.save(config);
  }
}
