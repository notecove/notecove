/**
 * Profile creation for the wizard: profile entry, database, first storage directory
 * (optionally encrypted). Anything it made is removed again if it fails part way.
 */

import { join, basename } from 'path';
import * as fs from 'fs/promises';
import {
  generateBase32Id,
  type Profile,
  type ProfileMode,
  type ProfileStorage,
} from '@notecove/shared';
import { initializeProfileDatabase } from './profile-database-init';
import { setSDFolderIcon } from './sd-folder-icon';
import { checkIsExistingSd } from './sd-id-migration';
import type { SdKeyService, UnlockMode } from './storage/sd-key-service';

export interface CreateProfileConfig {
  name: string;
  mode: ProfileMode;
  storagePath?: string;
  customSdName?: string;
  username?: string;
  handle?: string;
  /** Create the first storage directory encrypted */
  encryption?: { passphrase: string; mode?: UnlockMode; localPassword?: string };
}

export interface ProfileCreationDeps {
  storage: ProfileStorage;
  isDevBuild: boolean;
  createKeyService: (profileId: string) => SdKeyService;
}

export async function createProfileWithConfig(
  deps: ProfileCreationDeps,
  config: CreateProfileConfig
): Promise<Profile & { recoveryKey?: string }> {
  const enc = config.encryption;
  if (enc) {
    if (enc.mode !== undefined && enc.mode !== 'passwordless' && enc.mode !== 'password') {
      throw new Error('Invalid unlock mode');
    }
    if (enc.mode === 'password' && !enc.localPassword) {
      throw new Error('A local password is required for password unlock mode');
    }
  }

  const currentConfig = await deps.storage.loadProfiles();

  // Create profile with mode and initialization data
  const newProfile: Profile = {
    id: generateBase32Id(),
    name: config.name,
    isDev: deps.isDevBuild,
    mode: config.mode,
    created: Date.now(),
    lastUsed: Date.now(),
  };

  // Store initialization data for first-launch setup (username/handle only)
  // Note: storagePath is now handled via database, not profile config
  if (config.username) {
    newProfile.initialUsername = config.username;
  }
  if (config.handle) {
    newProfile.initialHandle = config.handle;
  }

  currentConfig.profiles.push(newProfile);
  await deps.storage.saveProfiles(currentConfig);

  // Whatever we make below is undone if anything fails
  let createdDir: string | null = null;
  try {
    // Ensure profile data directory exists
    await deps.storage.ensureProfileDataDir(newProfile.id);

    // Create database and initial storage directory
    const dbPath = deps.storage.getProfileDatabasePath(newProfile.id);

    // Determine storage path based on mode:
    // - local/paranoid: use profile directory (~/Library/Application Support/NoteCove/profiles/{id}/storage)
    // - cloud/custom: use provided storagePath (required for these modes)
    let storagePath: string;
    if (config.storagePath) {
      storagePath = config.storagePath;
    } else if (config.mode === 'local' || config.mode === 'paranoid') {
      // Local and paranoid modes default to profile-specific storage
      storagePath = join(deps.storage.getProfileDataDir(newProfile.id), 'storage');
    } else {
      // Cloud and custom modes require an explicit storage path
      throw new Error(`Storage path is required for ${config.mode} mode`);
    }

    // For custom mode with sdName: create the subdirectory inside parent path,
    // unless the parent path or the combined path is already an existing SD.
    if (config.customSdName) {
      const trimmedName = config.customSdName.trim();
      if (!trimmedName || trimmedName.includes('/') || trimmedName.includes('\\')) {
        throw new Error('Invalid SD name: must be non-empty and contain no path separators');
      }
      const parentIsExistingSd = await checkIsExistingSd(storagePath);
      const combinedPath = join(storagePath, trimmedName);
      const combinedIsExistingSd = !parentIsExistingSd && (await checkIsExistingSd(combinedPath));

      if (parentIsExistingSd) {
        // Use the selected folder directly — don't create a nested subdirectory.
        // storagePath remains unchanged; the user-provided name is used as the display name.
      } else if (combinedIsExistingSd) {
        // The parent+name path is an existing SD — use it directly.
        storagePath = combinedPath;
      } else {
        storagePath = combinedPath;
        try {
          await fs.mkdir(storagePath, { recursive: false });
          createdDir = storagePath;
        } catch (err: unknown) {
          const e = err as NodeJS.ErrnoException;
          if (e.code === 'EEXIST') {
            throw new Error(`A folder named "${trimmedName}" already exists at that location`, {
              cause: err,
            });
          }
          throw err;
        }
      }
    }

    const sdDisplayName =
      config.customSdName?.trim() ||
      (config.mode !== 'local' && config.mode !== 'paranoid' ? basename(storagePath) : null) ||
      'Default';
    if (config.encryption && (await checkIsExistingSd(storagePath))) {
      throw new Error('An existing storage directory cannot be created encrypted');
    }
    const { recoveryKey } = await initializeProfileDatabase(
      dbPath,
      storagePath,
      sdDisplayName,
      config.encryption
        ? { keyService: deps.createKeyService(newProfile.id), ...config.encryption }
        : undefined
    );
    console.log(`[ProfilePicker] Created profile "${config.name}" with SD at ${storagePath}`);

    // Apply folder icon (fire-and-forget, non-fatal)
    void setSDFolderIcon(storagePath);

    return recoveryKey ? { ...newProfile, recoveryKey } : newProfile;
  } catch (err) {
    await rollbackProfile(deps.storage, newProfile.id, createdDir);
    throw err;
  }
}

async function rollbackProfile(
  storage: ProfileStorage,
  profileId: string,
  createdDir: string | null
): Promise<void> {
  try {
    const latest = await storage.loadProfiles();
    latest.profiles = latest.profiles.filter((p) => p.id !== profileId);
    await storage.saveProfiles(latest);
  } catch {
    // best effort
  }
  await fs
    .rm(storage.getProfileDataDir(profileId), { recursive: true, force: true })
    .catch(() => undefined);
  if (createdDir) {
    await fs.rm(createdDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
