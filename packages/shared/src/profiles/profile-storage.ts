/**
 * Profile Storage
 *
 * Manages loading and saving of profile configuration from profiles.json.
 * Uses a FileSystemAdapter for cross-platform compatibility.
 *
 * File location: ~/Library/Application Support/NoteCove/profiles.json
 * Profile data: ~/Library/Application Support/NoteCove/profiles/<profile-id>/
 */

import type { FileSystemAdapter } from '../storage/types.js';
import type { Profile, ProfileMode, ProfilesConfig } from './types.js';
import { createEmptyProfilesConfig, createProfile } from './types.js';
import { isFullUuid, uuidToCompact } from '../utils/uuid-encoding.js';

/** Filename for the profiles configuration */
const PROFILES_CONFIG_FILENAME = 'profiles.json';

/** Directory name for profile data */
const PROFILES_DIR = 'profiles';

/** Database filename within each profile directory */
const DATABASE_FILENAME = 'notecove.db';

/**
 * ProfileStorage handles reading and writing profile configuration.
 *
 * The configuration is stored in a JSON file at the app data directory level,
 * while each profile's database and data are stored in subdirectories.
 */
export class ProfileStorage {
  /** Path to profiles.json */
  private readonly configPath: string;

  /** Path to profiles directory */
  private readonly profilesDir: string;

  constructor(
    private readonly fs: FileSystemAdapter,
    private readonly appDataDir: string
  ) {
    this.configPath = fs.joinPath(appDataDir, PROFILES_CONFIG_FILENAME);
    this.profilesDir = fs.joinPath(appDataDir, PROFILES_DIR);
  }

  /**
   * Load profiles configuration from disk.
   *
   * Returns an empty config if:
   * - The file doesn't exist (first run)
   * - The file is corrupted (recovery)
   *
   * Migrates full-form UUIDs (36 chars) to compact form (22 chars) automatically.
   * This involves renaming the profile directory and updating the config.
   *
   * @returns The loaded ProfilesConfig or empty config
   */
  async loadProfiles(): Promise<ProfilesConfig> {
    try {
      // Check if file exists
      const exists = await this.fs.exists(this.configPath);
      if (!exists) {
        console.log('[ProfileStorage] profiles.json not found, returning empty config');
        return createEmptyProfilesConfig();
      }

      // Read and parse the file
      const data = await this.fs.readFile(this.configPath);
      const content = new TextDecoder().decode(data);
      const config = JSON.parse(content) as ProfilesConfig;

      console.log(`[ProfileStorage] Loaded ${config.profiles.length} profiles`);

      // Migrate full-form UUIDs to compact form
      const migratedConfig = await this.migrateProfileIds(config);

      return migratedConfig;
    } catch (error) {
      // File corrupted or other error - return empty config for recovery
      console.error(
        '[ProfileStorage] Failed to load profiles.json, returning empty config:',
        error
      );
      return createEmptyProfilesConfig();
    }
  }

  /**
   * Migrate profile IDs from full-form EntityId (36 chars) to compact form (22 chars).
   *
   * For each profile with a full-form EntityId:
   * 1. Convert the ID to compact form
   * 2. Rename the profile directory
   * 3. Update the profile.id
   * 4. Update defaultProfileId if it references the old ID
   *
   * If directory rename fails, the profile is skipped (keeps old ID).
   */
  private async migrateProfileIds(config: ProfilesConfig): Promise<ProfilesConfig> {
    // Check if rename is supported by the filesystem adapter
    if (!this.fs.rename) {
      // Can't migrate without rename support - return config as-is
      return config;
    }

    // Track which old IDs were migrated to new IDs
    const idMigrations = new Map<string, string>();

    // Check each profile for full-form UUIDs
    for (const profile of config.profiles) {
      if (isFullUuid(profile.id)) {
        const oldId = profile.id;
        const newId = uuidToCompact(oldId);
        const oldPath = this.getProfileDataDir(oldId);
        const newPath = this.fs.joinPath(this.profilesDir, newId);

        try {
          // Rename the directory first
          await this.fs.rename(oldPath, newPath);
          console.log(`[ProfileStorage] Migrated profile directory: ${oldId} → ${newId}`);

          // Update the profile ID
          profile.id = newId;
          idMigrations.set(oldId, newId);
        } catch (error) {
          // Rename failed - log warning and skip this profile
          console.warn(
            `[ProfileStorage] Failed to migrate profile ${oldId}, keeping old ID:`,
            error
          );
        }
      }
    }

    // If any profiles were migrated, update defaultProfileId and save
    if (idMigrations.size > 0) {
      // Update defaultProfileId if it was migrated
      if (config.defaultProfileId && idMigrations.has(config.defaultProfileId)) {
        const newDefaultId = idMigrations.get(config.defaultProfileId);
        if (newDefaultId) {
          config.defaultProfileId = newDefaultId;
          console.log(`[ProfileStorage] Updated defaultProfileId: ${newDefaultId}`);
        }
      }

      // Save the updated config
      await this.saveProfiles(config);
      console.log(
        `[ProfileStorage] Saved migrated config (${idMigrations.size} profiles migrated)`
      );
    }

    return config;
  }

  /**
   * Save profiles configuration to disk.
   *
   * Creates the app data directory if it doesn't exist.
   * Writes atomically to prevent corruption.
   *
   * @param config - The ProfilesConfig to save
   */
  async saveProfiles(config: ProfilesConfig): Promise<void> {
    try {
      // Ensure the app data directory exists
      await this.fs.mkdir(this.appDataDir);

      // Serialize to JSON with pretty formatting for debugging
      const content = JSON.stringify(config, null, 2);
      const data = new TextEncoder().encode(content);

      // Write to disk (atomicity depends on FileSystemAdapter implementation)
      await this.fs.writeFile(this.configPath, data);

      console.log(`[ProfileStorage] Saved ${config.profiles.length} profiles`);
    } catch (error) {
      console.error('[ProfileStorage] Failed to save profiles.json:', error);
      throw error;
    }
  }

  /**
   * Get the path to a profile's database file.
   *
   * @param profileId - The profile's unique ID
   * @returns Path to the profile's notecove.db file
   */
  getProfileDatabasePath(profileId: string): string {
    return this.fs.joinPath(this.profilesDir, profileId, DATABASE_FILENAME);
  }

  /**
   * Get the path to a profile's data directory.
   *
   * This directory contains the profile's database and any other profile-specific data.
   *
   * @param profileId - The profile's unique ID
   * @returns Path to the profile's data directory
   */
  getProfileDataDir(profileId: string): string {
    return this.fs.joinPath(this.profilesDir, profileId);
  }

  /**
   * Ensure a profile's data directory exists.
   *
   * Creates the directory structure if needed.
   *
   * @param profileId - The profile's unique ID
   */
  async ensureProfileDataDir(profileId: string): Promise<void> {
    const profileDir = this.getProfileDataDir(profileId);
    await this.fs.mkdir(profileDir);
    console.log(`[ProfileStorage] Ensured profile directory exists: ${profileDir}`);
  }

  /**
   * Create a new profile with the given name, dev status, and optional mode.
   *
   * Creates the profile entry in profiles.json and the profile's data directory.
   *
   * @param name - Display name for the profile
   * @param isDev - Whether this is a development profile
   * @param mode - Profile mode (defaults to 'local' if not specified)
   * @returns The newly created Profile
   */
  async createProfile(name: string, isDev: boolean, mode?: ProfileMode): Promise<Profile> {
    // Create the profile object using the helper from types.ts
    const profile = createProfile(name, isDev, mode);

    // Load existing config and add the new profile
    const config = await this.loadProfiles();
    config.profiles.push(profile);

    // Save the updated config
    await this.saveProfiles(config);

    // Create the profile's data directory
    await this.ensureProfileDataDir(profile.id);

    console.log(`[ProfileStorage] Created profile: ${profile.name} (${profile.id})`);
    return profile;
  }

  /**
   * Delete a profile from the configuration.
   *
   * Note: This only removes the profile entry from profiles.json.
   * The profile's data directory is NOT deleted (per requirements).
   * The user can manually delete the directory if desired.
   *
   * @param profileId - The ID of the profile to delete
   * @throws Error if profile does not exist
   */
  async deleteProfile(profileId: string): Promise<void> {
    const config = await this.loadProfiles();

    // Find the profile
    const profileIndex = config.profiles.findIndex((p) => p.id === profileId);
    if (profileIndex === -1) {
      throw new Error('Profile not found');
    }

    // Remove the profile from the array
    config.profiles.splice(profileIndex, 1);

    // Clear defaultProfileId if we're deleting the default profile
    if (config.defaultProfileId === profileId) {
      config.defaultProfileId = null;
      config.skipPicker = false; // Reset skipPicker since there's no default
    }

    // Save the updated config
    await this.saveProfiles(config);

    console.log(`[ProfileStorage] Deleted profile: ${profileId}`);
  }

  /**
   * Rename a profile.
   *
   * @param profileId - The ID of the profile to rename
   * @param newName - The new display name
   * @throws Error if profile does not exist or name is empty
   */
  async renameProfile(profileId: string, newName: string): Promise<void> {
    // Validate the new name
    if (!newName.trim()) {
      throw new Error('Profile name cannot be empty');
    }

    const config = await this.loadProfiles();

    // Find the profile
    const profile = config.profiles.find((p) => p.id === profileId);
    if (!profile) {
      throw new Error('Profile not found');
    }

    // Update the name
    profile.name = newName.trim();

    // Save the updated config
    await this.saveProfiles(config);

    console.log(`[ProfileStorage] Renamed profile ${profileId} to: ${newName}`);
  }

  /**
   * Update the lastUsed timestamp for a profile.
   *
   * @param profileId - The ID of the profile to update
   */
  async updateLastUsed(profileId: string): Promise<void> {
    const config = await this.loadProfiles();

    const profile = config.profiles.find((p) => p.id === profileId);
    if (!profile) {
      // Silently ignore if profile doesn't exist (could be a test scenario)
      return;
    }

    profile.lastUsed = Date.now();

    await this.saveProfiles(config);
    console.log(`[ProfileStorage] Updated lastUsed for profile: ${profileId}`);
  }

  /**
   * Clear the "skip picker" preference.
   *
   * This resets the skipPicker flag to false, forcing the profile picker
   * to be shown on next launch. The defaultProfileId is kept so the user's
   * preferred profile is still pre-selected.
   */
  async clearSkipPicker(): Promise<void> {
    const config = await this.loadProfiles();
    config.skipPicker = false;
    await this.saveProfiles(config);
    console.log('[ProfileStorage] Cleared skipPicker preference');
  }

  /**
   * Clear initialization data from a profile.
   *
   * This removes the initialUsername and initialHandle fields that were set
   * by the wizard. Called after these settings have been applied on first
   * launch to prevent re-application.
   *
   * Note: initialStoragePath was removed - SD is now created during profile creation.
   *
   * @param profileId - The ID of the profile to update
   */
  async clearInitializationData(profileId: string): Promise<void> {
    const config = await this.loadProfiles();

    const profile = config.profiles.find((p) => p.id === profileId);
    if (!profile) {
      // Silently ignore if profile doesn't exist
      return;
    }

    // Remove initialization fields
    delete profile.initialUsername;
    delete profile.initialHandle;

    await this.saveProfiles(config);
    console.log(`[ProfileStorage] Cleared initialization data for profile: ${profileId}`);
  }
}
