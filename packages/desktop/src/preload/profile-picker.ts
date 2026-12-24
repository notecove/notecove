/**
 * Profile Picker Preload Script
 *
 * Exposes IPC methods to the profile picker renderer.
 * This is a separate preload from the main app to keep the picker isolated.
 */

import { contextBridge, ipcRenderer } from 'electron';
import type { ProfileMode } from '@notecove/shared';

/** Profile type exposed to renderer */
interface Profile {
  id: string;
  name: string;
  isDev: boolean;
  mode?: ProfileMode;
  created: number;
  lastUsed: number;
}

/** Data returned by getProfiles */
interface ProfilesData {
  profiles: Profile[];
  defaultProfileId: string | null;
  skipPicker: boolean;
  isDevBuild: boolean;
  allowOpenAlongside: boolean;
  lockedProfileIds: string[];
}

// Expose profile picker API to renderer
contextBridge.exposeInMainWorld('profilePickerAPI', {
  /**
   * Get the list of profiles and configuration
   */
  getProfiles: (): Promise<ProfilesData> =>
    ipcRenderer.invoke('profile-picker:getProfiles') as Promise<ProfilesData>,

  /**
   * Select a profile and close the picker
   * @param profileId - The profile to select
   * @param skipPicker - Whether to skip the picker next time (production only)
   * @param openInNewWindow - Whether to open the profile in a new window alongside the current one
   */
  selectProfile: (
    profileId: string,
    skipPicker: boolean,
    openInNewWindow: boolean
  ): Promise<void> =>
    ipcRenderer.invoke(
      'profile-picker:selectProfile',
      profileId,
      skipPicker,
      openInNewWindow
    ) as Promise<void>,

  /**
   * Cancel profile selection and close the picker
   */
  cancel: (): Promise<void> => ipcRenderer.invoke('profile-picker:cancel') as Promise<void>,

  /**
   * Create a new profile (simple - used as fallback during development)
   * @param name - The display name for the new profile
   * @returns The newly created profile
   */
  createProfile: (name: string): Promise<Profile> =>
    ipcRenderer.invoke('profile-picker:createProfile', name) as Promise<Profile>,

  /**
   * Create a new profile with wizard configuration
   * @param config - Full wizard configuration
   * @returns The newly created profile
   */
  createProfileWithConfig: (config: {
    name: string;
    mode: ProfileMode;
    storagePath?: string;
    customSdName?: string;
    username?: string;
    handle?: string;
    encryption?: { passphrase: string; mode?: 'passwordless' | 'password'; localPassword?: string };
    attachEncrypted?: {
      secret: { passphrase: string } | { recoveryKey: string };
      mode?: 'passwordless' | 'password';
      localPassword?: string;
    };
  }): Promise<Profile & { recoveryKey?: string }> =>
    ipcRenderer.invoke('profile-picker:createProfileWithConfig', config) as Promise<
      Profile & { recoveryKey?: string }
    >,

  /**
   * Delete a profile
   * @param profileId - The ID of the profile to delete
   */
  deleteProfile: (profileId: string): Promise<void> =>
    ipcRenderer.invoke('profile-picker:deleteProfile', profileId) as Promise<void>,

  /**
   * Rename a profile
   * @param profileId - The ID of the profile to rename
   * @param newName - The new display name
   */
  renameProfile: (profileId: string, newName: string): Promise<void> =>
    ipcRenderer.invoke('profile-picker:renameProfile', profileId, newName) as Promise<void>,

  /**
   * Get detected cloud storage paths
   * @returns Object mapping provider names to their paths (only includes existing paths)
   */
  getCloudStoragePaths: (): Promise<Record<string, string>> =>
    ipcRenderer.invoke('profile-picker:getCloudStoragePaths') as Promise<Record<string, string>>,

  /**
   * Get the default storage path for local mode (~/Documents/NoteCove)
   * @returns The default storage path
   */
  getDefaultStoragePath: (): Promise<string> =>
    ipcRenderer.invoke('profile-picker:getDefaultStoragePath') as Promise<string>,

  /**
   * Get the base directory where all profile storage directories live
   * @returns The profiles base path (e.g. ~/Library/Application Support/NoteCove/profiles on macOS)
   */
  getProfilesBasePath: (): Promise<string> =>
    ipcRenderer.invoke('profile-picker:getProfilesBasePath') as Promise<string>,

  /**
   * What this device supports for encrypted storage
   * @returns passwordlessAvailable is false without a system keyring (e.g. Linux without one)
   */
  getEncryptionCapabilities: (): Promise<{ passwordlessAvailable: boolean }> =>
    ipcRenderer.invoke('profile-picker:getEncryptionCapabilities') as Promise<{
      passwordlessAvailable: boolean;
    }>,

  /**
   * Show directory picker dialog for custom storage path
   * @param defaultPath - Optional default path to start from
   * @returns Selected path or null if cancelled
   */
  selectStoragePath: (defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke('profile-picker:selectStoragePath', defaultPath) as Promise<string | null>,

  /**
   * Get IDs of profiles currently locked by a live process (for polling)
   * @returns Array of profile IDs that are currently in use
   */
  getLockedProfileIds: (): Promise<string[]> =>
    ipcRenderer.invoke('profile-picker:getLockedProfileIds') as Promise<string[]>,

  /**
   * Check whether a folder is an existing NoteCove Storage Space
   * @param folderPath - The folder path to check
   * @returns True if the folder contains an SD_ID file
   */
  checkExistingSd: (folderPath: string): Promise<boolean> =>
    ipcRenderer.invoke('profile-picker:checkExistingSd', folderPath) as Promise<boolean>,

  /** Is the folder a storage directory, and is it encrypted (and its keys present)? */
  inspectPath: (folderPath: string): Promise<SdPathInfo> =>
    ipcRenderer.invoke('profile-picker:inspectPath', folderPath) as Promise<SdPathInfo>,
});

interface SdPathInfo {
  isSd: boolean;
  encrypted: boolean;
  sdId: string | null;
  keysPresent: boolean;
}

/** Wizard configuration for creating a profile */
interface WizardConfig {
  name: string;
  mode: ProfileMode;
  storagePath?: string;
  customSdName?: string;
  username?: string;
  handle?: string;
  encryption?: { passphrase: string; mode?: 'passwordless' | 'password'; localPassword?: string };
  attachEncrypted?: {
    secret: { passphrase: string } | { recoveryKey: string };
    mode?: 'passwordless' | 'password';
    localPassword?: string;
  };
}

/** Profile picker API interface */
interface ProfilePickerAPI {
  getProfiles: () => Promise<ProfilesData>;
  selectProfile: (
    profileId: string,
    skipPicker: boolean,
    openInNewWindow: boolean
  ) => Promise<void>;
  cancel: () => Promise<void>;
  createProfile: (name: string) => Promise<Profile>;
  createProfileWithConfig: (config: WizardConfig) => Promise<Profile & { recoveryKey?: string }>;
  deleteProfile: (profileId: string) => Promise<void>;
  renameProfile: (profileId: string, newName: string) => Promise<void>;
  getCloudStoragePaths: () => Promise<Record<string, string>>;
  getDefaultStoragePath: () => Promise<string>;
  getProfilesBasePath: () => Promise<string>;
  getEncryptionCapabilities: () => Promise<{ passwordlessAvailable: boolean }>;
  selectStoragePath: (defaultPath?: string) => Promise<string | null>;
  getLockedProfileIds: () => Promise<string[]>;
  checkExistingSd: (folderPath: string) => Promise<boolean>;
  inspectPath: (folderPath: string) => Promise<SdPathInfo>;
}

// Type declaration for window
declare global {
  interface Window {
    profilePickerAPI: ProfilePickerAPI | undefined;
  }
}
