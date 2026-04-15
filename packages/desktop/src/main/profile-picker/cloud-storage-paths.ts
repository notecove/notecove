/**
 * Cloud Storage Path Detection
 *
 * Detects available cloud storage provider paths on the current system.
 * Returns only paths that exist and are suitable for storing NoteCove data.
 *
 * I/O is injected via CloudStoragePathsDeps for unit-testability.
 */

import { join } from 'path';
import * as os from 'os';
import * as fs from 'fs/promises';
import type { Stats } from 'fs';

export interface CloudStoragePathsDeps {
  homedir: () => string;
  platform: () => string;
  stat: (p: string) => Promise<Stats>;
  readdir: (p: string) => Promise<string[]>;
}

function createDefaultDeps(): CloudStoragePathsDeps {
  return {
    homedir: () => os.homedir(),
    platform: () => os.platform(),
    stat: (p) => fs.stat(p),
    readdir: (p) => fs.readdir(p),
  };
}

async function dirExists(deps: CloudStoragePathsDeps, p: string): Promise<boolean> {
  try {
    const stats = await deps.stat(p);
    return stats.isDirectory();
  } catch {
    return false;
  }
}

/**
 * Get detected cloud storage paths suitable for NoteCove profiles.
 *
 * For Google Drive: prefers the `My Drive` subdirectory over the sync root,
 * since the sync root is typically not writable. Detects both the legacy
 * Backup and Sync path (`~/Google Drive/My Drive`) and the modern Drive for
 * Desktop path (`~/Library/CloudStorage/GoogleDrive-{email}/My Drive`).
 *
 * Returns only paths that actually exist on the system.
 */
export async function getCloudStoragePaths(
  deps: CloudStoragePathsDeps = createDefaultDeps()
): Promise<Record<string, string>> {
  const homeDir = deps.homedir();
  const platform = deps.platform();
  const result: Record<string, string> = {};

  // iCloud Drive
  if (platform === 'darwin') {
    const icloudPath = join(homeDir, 'Library/Mobile Documents/com~apple~CloudDocs');
    if (await dirExists(deps, icloudPath)) {
      result['iCloud Drive'] = icloudPath;
    }
  } else if (platform === 'win32') {
    const icloudPath = join(homeDir, 'iCloudDrive');
    if (await dirExists(deps, icloudPath)) {
      result['iCloud Drive'] = icloudPath;
    }
  }

  // Dropbox (all platforms)
  const dropboxPath = join(homeDir, 'Dropbox');
  if (await dirExists(deps, dropboxPath)) {
    result['Dropbox'] = dropboxPath;
  }

  // OneDrive (macOS and Windows)
  if (platform === 'darwin' || platform === 'win32') {
    const onedrivePath = join(homeDir, 'OneDrive');
    if (await dirExists(deps, onedrivePath)) {
      result['OneDrive'] = onedrivePath;
    }
  }

  // Google Drive — legacy Backup and Sync: ~/Google Drive
  // Prefer ~/Google Drive/My Drive if it exists (that's the writable sync root)
  const legacyGdrive = join(homeDir, 'Google Drive');
  if (await dirExists(deps, legacyGdrive)) {
    const myDrive = join(legacyGdrive, 'My Drive');
    if (await dirExists(deps, myDrive)) {
      result['Google Drive (My Drive)'] = myDrive;
    } else {
      result['Google Drive'] = legacyGdrive;
    }
  }

  // Google Drive — modern Drive for Desktop (macOS): ~/Library/CloudStorage/GoogleDrive-{email}/My Drive
  if (platform === 'darwin') {
    const cloudStorageDir = join(homeDir, 'Library', 'CloudStorage');
    let entries: string[] = [];
    try {
      entries = await deps.readdir(cloudStorageDir);
    } catch {
      // ~/Library/CloudStorage doesn't exist — Drive for Desktop not installed
    }

    const gdriveEntries = entries.filter((e) => e.startsWith('GoogleDrive-'));
    for (const entry of gdriveEntries) {
      const myDrivePath = join(cloudStorageDir, entry, 'My Drive');
      if (await dirExists(deps, myDrivePath)) {
        const email = entry.slice('GoogleDrive-'.length);
        const name =
          gdriveEntries.length === 1 ? 'Google Drive (My Drive)' : `Google Drive (${email})`;
        result[name] = myDrivePath;
      }
    }
  }

  return result;
}
