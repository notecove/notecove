/**
 * Cloud Sync Detector
 *
 * Detects whether a Storage Directory path lives inside a cloud-synced folder
 * (iCloud Drive, Google Drive, Dropbox, or OneDrive). For iCloud, also checks
 * whether Desktop & Documents Folders sync is active and whether "Optimize Mac
 * Storage" is enabled (which aggressively evicts local copies).
 *
 * All I/O is injected via CloudSyncDetectorDeps so the logic is unit-testable
 * without hitting the real filesystem or running shell commands.
 */

import { posix, sep } from 'path';
import { homedir as osHomedir } from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { access } from 'fs/promises';

const execFileAsync = promisify(execFile);

export type CloudSyncProvider = 'icloud' | 'gdrive' | 'dropbox' | 'onedrive';

interface CloudSyncDetection {
  /** The detected cloud sync provider */
  provider: CloudSyncProvider;
  /** Human-readable provider name for display */
  providerName: string;
  /** True when iCloud "Optimize Mac Storage" is on — files can be silently evicted */
  isEvictionRisk: boolean;
  /** True for providers where we can programmatically pin (iCloud, GDrive) */
  canAutoPin: boolean;
}

export interface CloudSyncDetectorDeps {
  /** Returns the current user's home directory */
  homedir: () => string;
  /**
   * Reads a macOS defaults value.
   * Returns the string value, or null if the key/domain doesn't exist or the
   * command fails.
   */
  runDefaults: (domain: string, key: string) => Promise<string | null>;
  /** Returns true if the given path exists on disk */
  pathExists: (path: string) => Promise<boolean>;
}

/** Production deps that call the real OS */
export function createDefaultDeps(): CloudSyncDetectorDeps {
  return {
    homedir: osHomedir,
    runDefaults: async (domain, key) => {
      try {
        const { stdout } = await execFileAsync('defaults', ['read', domain, key]);
        return stdout.trim();
      } catch {
        return null;
      }
    },
    pathExists: async (p) => {
      try {
        await access(p);
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** Converts the host separator to '/' (a no-op where '/' is already the separator). */
function toForwardSlashes(p: string): string {
  return sep === '\\' ? p.replace(/\\/g, '/') : p;
}

/**
 * Checks whether sdPath lives inside a cloud-synced folder.
 *
 * Returns a CloudSyncDetection object if cloud sync is detected, or null if
 * the SD is in a normal local directory.
 */
export async function detectCloudSync(
  sdPath: string,
  deps: CloudSyncDetectorDeps
): Promise<CloudSyncDetection | null> {
  // Everything below compares forward-slash paths, so Windows paths (C:\Users\...) are converted first
  const join = posix.join;
  const home = toForwardSlashes(deps.homedir());

  // Normalize path for comparison — ensure trailing slash so we don't
  // accidentally match a path that merely starts with the same prefix
  const slashed = toForwardSlashes(sdPath);
  const normalized = slashed.endsWith('/') ? slashed : slashed + '/';

  const underPath = (prefix: string): boolean => {
    const p = prefix.endsWith('/') ? prefix : prefix + '/';
    return normalized.startsWith(p);
  };

  // --- iCloud Drive (direct path) ---
  const icloudRoot = join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
  if (underPath(icloudRoot)) {
    const isEvictionRisk = await checkICloudEvictionRisk(deps);
    return { provider: 'icloud', providerName: 'iCloud Drive', isEvictionRisk, canAutoPin: true };
  }

  // --- iCloud Desktop & Documents Folders ---
  // When this iCloud feature is on, ~/Desktop and ~/Documents are synced and
  // files can be evicted. We detect it by checking whether the corresponding
  // iCloud mirror path exists on disk.
  const desktopPath = join(home, 'Desktop');
  const documentsPath = join(home, 'Documents');

  if (underPath(desktopPath) || underPath(documentsPath)) {
    try {
      const icloudDesktop = join(icloudRoot, 'Desktop');
      const icloudDocuments = join(icloudRoot, 'Documents');
      const [desktopSynced, documentsSynced] = await Promise.all([
        deps.pathExists(icloudDesktop),
        deps.pathExists(icloudDocuments),
      ]);

      const isUnderDesktop = underPath(desktopPath);
      const isUnderDocuments = underPath(documentsPath);

      if ((isUnderDesktop && desktopSynced) || (isUnderDocuments && documentsSynced)) {
        const isEvictionRisk = await checkICloudEvictionRisk(deps);
        return {
          provider: 'icloud',
          providerName: 'iCloud Drive',
          isEvictionRisk,
          canAutoPin: true,
        };
      }
    } catch {
      // pathExists threw — can't confirm Desktop sync is on; treat as non-cloud
      return null;
    }
  }

  // --- Google Drive (macOS Ventura+ path under ~/Library/CloudStorage/) ---
  const cloudStorageDir = join(home, 'Library', 'CloudStorage');
  if (underPath(cloudStorageDir)) {
    // Check specific providers by folder name prefix within CloudStorage
    const relative = normalized.slice(cloudStorageDir.length + 1); // strip leading /
    if (relative.startsWith('GoogleDrive-')) {
      return {
        provider: 'gdrive',
        providerName: 'Google Drive',
        isEvictionRisk: false,
        canAutoPin: true,
      };
    }
    if (relative.startsWith('Dropbox-')) {
      return {
        provider: 'dropbox',
        providerName: 'Dropbox',
        isEvictionRisk: false,
        canAutoPin: false,
      };
    }
    if (relative.startsWith('OneDrive-')) {
      return {
        provider: 'onedrive',
        providerName: 'OneDrive',
        isEvictionRisk: false,
        canAutoPin: false,
      };
    }
  }

  // --- Dropbox (legacy path) ---
  const dropboxLegacy = join(home, 'Dropbox');
  if (underPath(dropboxLegacy)) {
    return {
      provider: 'dropbox',
      providerName: 'Dropbox',
      isEvictionRisk: false,
      canAutoPin: false,
    };
  }

  // --- OneDrive (legacy path ~/OneDrive*) ---
  // OneDrive folders can have a suffix like "OneDrive - Company"
  const homeSlash = home.endsWith('/') ? home : home + '/';
  const relativeToHome = normalized.slice(homeSlash.length);
  if (relativeToHome.startsWith('OneDrive')) {
    return {
      provider: 'onedrive',
      providerName: 'OneDrive',
      isEvictionRisk: false,
      canAutoPin: false,
    };
  }

  return null;
}

/** Returns true if iCloud "Optimize Mac Storage" is enabled */
async function checkICloudEvictionRisk(deps: CloudSyncDetectorDeps): Promise<boolean> {
  try {
    const value = await deps.runDefaults('com.apple.bird', 'optimize-storage');
    return value === '1';
  } catch {
    return false;
  }
}
