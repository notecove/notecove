/**
 * Profile Picker Window
 *
 * Main process module for showing the profile picker dialog.
 * This creates a separate BrowserWindow that displays the profile picker UI
 * and returns the selected profile ID.
 */

// Type-only: a real top-level `import ... from 'electron'` would be a static require,
// evaluated eagerly when this module loads — fatal in the packaged headless daemon, which
// has no node_modules/electron (see cli-server.ts's import-comment for the full explanation).
// Every value (app/BrowserWindow/dialog/ipcMain/safeStorage) is required lazily below, only
// inside the GUI-only functions that use them; getProfileStorage (used by the headless daemon)
// never reaches any of them.
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { join } from 'path';
import * as os from 'os';
// Not imported at module scope: @electron-toolkit/utils's `is.dev` reads `electron.app.isPackaged`
// eagerly at import time, which throws under ELECTRON_RUN_AS_NODE=1 (electron resolves to a path
// string there, so `electron.app` is undefined). getProfileStorage (used by the headless daemon)
// never touches `is`; only the GUI-only showProfilePicker below does, so it's loaded lazily there.
import {
  ProfileStorage,
  type Profile,
  type ProfileMode,
  getProfileMode,
  generateBase32Id,
} from '@notecove/shared';
import { getSdFileSystem } from '../storage/sd-file-system';
import { isProfileLocked } from '../profile-launcher';
import { initializeProfileDatabase } from '../profile-database-init';
import { createProfileWithConfig, type CreateProfileConfig } from '../profile-creation';
import { inspectSdPath } from '../storage/sd-inspect';
import { createSdKeyService } from '../storage/sd-key-service-factory';
import { isPasswordlessAvailable } from '../storage/sd-key-service';
import { checkIsExistingSd } from '../sd-id-migration';
import { getCloudStoragePaths } from './cloud-storage-paths';

/**
 * Check if app.getAppPath() returns dist-electron/main (vs package root or asar).
 *
 * This varies by launch method:
 * - Dev mode (`pnpm dev`): package root → use dist-electron/preload/...
 * - Test with `args: ['.']`: package root → use dist-electron/preload/...
 * - Test with explicit main path: dist-electron/main → use ../preload/...
 * - Production (asar): path to asar file → use dist-electron/preload/...
 *
 * Note: asar mode uses the same paths as dev mode because app.getAppPath()
 * returns the asar file path, and Electron's virtual filesystem allows
 * accessing files inside via asar-path/dist-electron/...
 */
function isAppPathInDistElectronMain(): boolean {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { app } = require('electron') as typeof import('electron');
  const appPath = app.getAppPath();
  return appPath.endsWith('dist-electron/main');
}

/**
 * Get the path to the profile picker preload script.
 */
function getProfilePickerPreloadPath(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { app } = require('electron') as typeof import('electron');
  if (isAppPathInDistElectronMain()) {
    return join(app.getAppPath(), '..', 'preload/profile-picker.js');
  }
  return join(app.getAppPath(), 'dist-electron/preload/profile-picker.js');
}

/**
 * Get the path to the profile picker HTML file.
 */
function getProfilePickerRendererPath(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { app } = require('electron') as typeof import('electron');
  if (isAppPathInDistElectronMain()) {
    return join(app.getAppPath(), '..', 'renderer/profile-picker/index.html');
  }
  return join(app.getAppPath(), 'dist-electron/renderer/profile-picker/index.html');
}

/** Result from showing the profile picker */
interface ProfilePickerResult {
  /** Selected profile ID, or null if cancelled */
  profileId: string | null;
  /** Profile mode, or null if cancelled */
  mode: ProfileMode | null;
  /** Whether to skip picker in future (production only) */
  skipPicker: boolean;
  /** Whether to open the selected profile in a new window alongside the current one */
  openInNewWindow: boolean;
}

/** Options for showing the profile picker */
interface ProfilePickerOptions {
  /** Whether this is a dev build */
  isDevBuild: boolean;
  /** Path to the app data directory */
  appDataDir: string;
  /**
   * When true, always show the picker even if skipPicker is set.
   * Used by "Switch Profile..." so the user can explicitly switch even
   * if they previously chose "Don't ask again".
   */
  forceShow?: boolean;
  /**
   * When true, the picker shows an "Open in new window" checkbox.
   * Only relevant when triggered via File > Switch Profile (not initial launch).
   */
  allowOpenAlongside?: boolean;
}

let pickerWindow: BrowserWindow | null = null;
// Keyed by appDataDir rather than a single nullable instance: a real process only ever calls
// this with one appDataDir for its whole lifetime, but Jest runs many tests with distinct
// appDataDirs in one process, and a single shared instance would silently serve every test's
// profiles from whichever dir happened to initialize it first.
const profileStorageByDataDir = new Map<string, ProfileStorage>();
let resolveSelection: ((result: ProfilePickerResult) => void) | null = null;

/**
 * Initialize profile storage
 */
function initProfileStorage(appDataDir: string): ProfileStorage {
  let storage = profileStorageByDataDir.get(appDataDir);
  if (!storage) {
    const fs = getSdFileSystem();
    storage = new ProfileStorage(fs, appDataDir);
    profileStorageByDataDir.set(appDataDir, storage);
  }
  return storage;
}

/**
 * Register IPC handlers for the profile picker
 */
function registerIPCHandlers(options: ProfilePickerOptions): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const electron = require('electron') as typeof import('electron');
  const { app, BrowserWindow, dialog, ipcMain, safeStorage } = electron;
  // Remove any existing handlers first (safe for re-entry when switching profiles)
  unregisterIPCHandlers();

  const storage = initProfileStorage(options.appDataDir);

  // Get list of profiles
  ipcMain.handle('profile-picker:getProfiles', async () => {
    const config = await storage.loadProfiles();
    const lockedProfileIds = (
      await Promise.all(
        config.profiles.map(async (p) => ({
          id: p.id,
          locked: await isProfileLocked(options.appDataDir, p.id),
        }))
      )
    )
      .filter((r) => r.locked)
      .map((r) => r.id);
    return {
      profiles: config.profiles,
      defaultProfileId: config.defaultProfileId,
      skipPicker: config.skipPicker,
      isDevBuild: options.isDevBuild,
      allowOpenAlongside: options.allowOpenAlongside ?? false,
      lockedProfileIds,
    };
  });

  // Select a profile
  ipcMain.handle(
    'profile-picker:selectProfile',
    async (_event, profileId: string, skipPicker: boolean, openInNewWindow: boolean = false) => {
      // Update lastUsed timestamp and save config
      const config = await storage.loadProfiles();
      const profile = config.profiles.find((p) => p.id === profileId);

      if (profile) {
        profile.lastUsed = Date.now();

        // Persist skipPicker preference — handles both setting and clearing.
        config.skipPicker = skipPicker;
        config.defaultProfileId = skipPicker ? profileId : null;

        await storage.saveProfiles(config);
      }

      // Get the profile mode (defaults to 'local' for profiles without mode)
      const mode = profile ? getProfileMode(profile) : 'local';

      // Resolve the promise with the selection
      if (resolveSelection) {
        resolveSelection({ profileId, mode, skipPicker, openInNewWindow });
        resolveSelection = null;
      }

      // Close the picker window
      if (pickerWindow && !pickerWindow.isDestroyed()) {
        pickerWindow.close();
      }
    }
  );

  // Cancel selection (close window without selecting)
  ipcMain.handle('profile-picker:cancel', () => {
    if (resolveSelection) {
      resolveSelection({ profileId: null, mode: null, skipPicker: false, openInNewWindow: false });
      resolveSelection = null;
    }

    if (pickerWindow && !pickerWindow.isDestroyed()) {
      pickerWindow.close();
    }
  });

  // Create a new profile
  ipcMain.handle('profile-picker:createProfile', async (_event, name: string) => {
    const config = await storage.loadProfiles();

    // Create profile with isDev matching build type
    const newProfile: Profile = {
      id: generateProfileId(),
      name,
      isDev: options.isDevBuild,
      created: Date.now(),
      lastUsed: Date.now(),
    };

    config.profiles.push(newProfile);
    await storage.saveProfiles(config);

    // Ensure profile data directory exists
    await storage.ensureProfileDataDir(newProfile.id);

    // Create database and initial storage directory
    // Simple create defaults to local mode with profile-specific storage
    const dbPath = storage.getProfileDatabasePath(newProfile.id);
    const storagePath = join(storage.getProfileDataDir(newProfile.id), 'storage');
    await initializeProfileDatabase(dbPath, storagePath);
    console.log(`[ProfilePicker] Created profile "${name}" with SD at ${storagePath}`);

    return newProfile;
  });

  // Delete a profile
  ipcMain.handle('profile-picker:deleteProfile', async (_event, profileId: string) => {
    await storage.deleteProfile(profileId);
  });

  // Rename a profile
  ipcMain.handle(
    'profile-picker:renameProfile',
    async (_event, profileId: string, newName: string) => {
      await storage.renameProfile(profileId, newName);
    }
  );

  // Create profile with full wizard configuration
  ipcMain.handle(
    'profile-picker:createProfileWithConfig',
    async (_event, config: CreateProfileConfig) =>
      createProfileWithConfig(
        {
          storage,
          isDevBuild: options.isDevBuild,
          createKeyService: (profileId) =>
            createSdKeyService({ profileId, sdFs: getSdFileSystem() }),
          passwordlessAvailable: () => isPasswordlessAvailable(safeStorage),
        },
        config
      )
  );

  // What this device can do for encrypted storage (no keyring → no automatic unlock)
  ipcMain.handle('profile-picker:getEncryptionCapabilities', () => ({
    passwordlessAvailable: isPasswordlessAvailable(safeStorage),
  }));

  // Get cloud storage paths
  ipcMain.handle('profile-picker:getCloudStoragePaths', async () => {
    return await getCloudStoragePaths();
  });

  // Get default storage path (used as starting directory for custom mode file picker)
  ipcMain.handle('profile-picker:getDefaultStoragePath', () => {
    const homeDir = os.homedir();
    return join(homeDir, 'Documents', 'NoteCove');
  });

  // Get the profiles base path (where all profile directories live)
  ipcMain.handle('profile-picker:getProfilesBasePath', () => {
    return join(app.getPath('userData'), 'profiles');
  });

  // Select storage path via directory picker
  ipcMain.handle(
    'profile-picker:selectStoragePath',
    async (event: IpcMainInvokeEvent, defaultPath?: string) => {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (!window) {
        return null;
      }

      const dialogOptions: Electron.OpenDialogOptions = {
        properties: ['openDirectory', 'createDirectory'],
        title: 'Select Storage Directory Location',
        buttonLabel: 'Select Folder',
      };

      if (defaultPath) {
        dialogOptions.defaultPath = defaultPath;
      }

      const result = await dialog.showOpenDialog(window, dialogOptions);

      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }

      return result.filePaths[0] ?? null;
    }
  );

  // Get IDs of currently locked profiles (lightweight poll — no full config reload)
  ipcMain.handle('profile-picker:getLockedProfileIds', async () => {
    const config = await storage.loadProfiles();
    const results = await Promise.all(
      config.profiles.map(async (p) => ({
        id: p.id,
        locked: await isProfileLocked(options.appDataDir, p.id),
      }))
    );
    return results.filter((r) => r.locked).map((r) => r.id);
  });

  // Check whether a folder is an existing NoteCove Storage Space
  ipcMain.handle('profile-picker:checkExistingSd', async (_event, folderPath: string) => {
    return checkIsExistingSd(folderPath);
  });

  // Is the folder an encrypted storage directory (so the wizard must ask for a secret)?
  ipcMain.handle('profile-picker:inspectPath', (_event, folderPath: string) =>
    inspectSdPath(getSdFileSystem(), folderPath)
  );
}

/**
 * Unregister IPC handlers
 */
function unregisterIPCHandlers(): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { ipcMain } = require('electron') as typeof import('electron');
  ipcMain.removeHandler('profile-picker:getProfiles');
  ipcMain.removeHandler('profile-picker:selectProfile');
  ipcMain.removeHandler('profile-picker:cancel');
  ipcMain.removeHandler('profile-picker:createProfile');
  ipcMain.removeHandler('profile-picker:createProfileWithConfig');
  ipcMain.removeHandler('profile-picker:getEncryptionCapabilities');
  ipcMain.removeHandler('profile-picker:deleteProfile');
  ipcMain.removeHandler('profile-picker:renameProfile');
  ipcMain.removeHandler('profile-picker:getCloudStoragePaths');
  ipcMain.removeHandler('profile-picker:getDefaultStoragePath');
  ipcMain.removeHandler('profile-picker:getProfilesBasePath');
  ipcMain.removeHandler('profile-picker:selectStoragePath');
  ipcMain.removeHandler('profile-picker:getLockedProfileIds');
  ipcMain.removeHandler('profile-picker:checkExistingSd');
  ipcMain.removeHandler('profile-picker:inspectPath');
}

/**
 * Generate a unique profile ID in Crockford Base32 format (26-char lowercase)
 */
function generateProfileId(): string {
  return generateBase32Id();
}

/**
 * Show the profile picker window and wait for selection
 *
 * @param options - Configuration options
 * @returns Promise that resolves with the selected profile ID
 */
export async function showProfilePicker(
  options: ProfilePickerOptions
): Promise<ProfilePickerResult> {
  // Check if we should skip the picker
  const storage = initProfileStorage(options.appDataDir);
  const config = await storage.loadProfiles();

  // Check if user wants to skip picker (but not when explicitly switching)
  if (!options.forceShow && config.skipPicker && config.defaultProfileId) {
    // Verify the default profile still exists
    const defaultProfile = config.profiles.find((p) => p.id === config.defaultProfileId);
    if (defaultProfile) {
      // Update lastUsed and return
      defaultProfile.lastUsed = Date.now();
      await storage.saveProfiles(config);
      return {
        profileId: config.defaultProfileId,
        mode: getProfileMode(defaultProfile),
        skipPicker: true,
        openInNewWindow: false,
      };
    }
  }

  // Auto-create Development profile if in dev mode and no profiles exist
  // Skip this in E2E wizard tests so they can test the full wizard flow
  if (options.isDevBuild && config.profiles.length === 0 && !process.env['E2E_WIZARD_TEST']) {
    const devProfile: Profile = {
      id: generateProfileId(),
      name: 'Development',
      isDev: true,
      mode: 'local', // Auto-created dev profiles default to local mode
      created: Date.now(),
      lastUsed: Date.now(),
    };
    config.profiles.push(devProfile);
    await storage.saveProfiles(config);
    await storage.ensureProfileDataDir(devProfile.id);

    // Create database and initial storage directory for dev profile
    // Local mode uses profile-specific storage
    const dbPath = storage.getProfileDatabasePath(devProfile.id);
    const storagePath = join(storage.getProfileDataDir(devProfile.id), 'storage');
    await initializeProfileDatabase(dbPath, storagePath);
    console.log(`[ProfilePicker] Auto-created Development profile with SD at ${storagePath}`);
  }

  // Register IPC handlers
  registerIPCHandlers(options);

  return new Promise((resolve) => {
    resolveSelection = resolve;

    // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
    const { BrowserWindow } = require('electron') as typeof import('electron');
    // Create the picker window
    pickerWindow = new BrowserWindow({
      width: 480,
      height: 475,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      title: 'Select Profile - NoteCove',
      show: false,
      webPreferences: {
        preload: getProfilePickerPreloadPath(),
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    pickerWindow.webContents.on('console-message', (event) => {
      console.log(`[PickerRenderer] ${event.message} (${event.sourceId}:${event.lineNumber})`);
    });
    pickerWindow.webContents.on(
      'did-fail-load',
      (_event, errorCode, errorDescription, validatedURL) => {
        console.log(`[PickerRenderer] did-fail-load`, errorCode, errorDescription, validatedURL);
      }
    );
    pickerWindow.webContents.on('render-process-gone', (_event, details) => {
      console.log(`[PickerRenderer] render-process-gone`, details);
    });

    pickerWindow.on('ready-to-show', () => {
      // Don't show window in test/headless mode (E2E tests)
      const isHeadless = process.env['NODE_ENV'] === 'test' || process.env['E2E_HEADLESS'] === '1';
      if (pickerWindow && !isHeadless) {
        pickerWindow.show();
        pickerWindow.focus();
      }
    });

    pickerWindow.on('closed', () => {
      pickerWindow = null;
      unregisterIPCHandlers();

      // If window was closed without selection, resolve with null
      if (resolveSelection) {
        resolveSelection({
          profileId: null,
          mode: null,
          skipPicker: false,
          openInNewWindow: false,
        });
        resolveSelection = null;
      }
    });

    // Load the picker renderer
    void (async () => {
      const { is } = await import('@electron-toolkit/utils');
      if (process.env['NODE_ENV'] === 'test' || !is.dev || !process.env['ELECTRON_RENDERER_URL']) {
        void pickerWindow?.loadFile(getProfilePickerRendererPath());
      } else {
        void pickerWindow?.loadURL(
          `${process.env['ELECTRON_RENDERER_URL']}/profile-picker/index.html`
        );
      }
    })();
  });
}

/**
 * Get the profile storage instance
 */
export function getProfileStorage(appDataDir: string): ProfileStorage {
  return initProfileStorage(appDataDir);
}
