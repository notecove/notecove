/**
 * Cloud Sync Pinner
 *
 * Pins a Storage Directory to always-local storage for supported cloud providers.
 *
 * iCloud:  brctl download <path> + xattr -w com.apple.fileprovider.pinning 1 <path>
 * GDrive:  xattr -w com.google.drivefs.pinned 1 <path>
 * Dropbox: no reliable programmatic API — returns manual instructions
 * OneDrive: no reliable programmatic API — returns manual instructions
 */

import { execFile } from 'child_process';
import { promisify } from 'util';
import type { CloudSyncProvider } from './cloud-sync-detector';

const execFileAsync = promisify(execFile);

export interface PinResult {
  /** True if automated pinning succeeded */
  success: boolean;
  /** True when the provider requires the user to take manual action */
  needsManualAction: boolean;
  /** Human-readable instructions for providers that require manual action */
  instructions?: string;
  /** Error message if success=false */
  error?: string;
}

/**
 * Attempts to pin the SD at sdPath to always-local storage for the given provider.
 */
export async function pinSDOffline(
  sdPath: string,
  provider: CloudSyncProvider
): Promise<PinResult> {
  switch (provider) {
    case 'icloud':
      return pinICloud(sdPath);
    case 'gdrive':
      return pinGDrive(sdPath);
    case 'dropbox':
      return {
        success: false,
        needsManualAction: true,
        instructions: 'Open Dropbox, right-click your NoteCove folder → "Make available offline".',
      };
    case 'onedrive':
      return {
        success: false,
        needsManualAction: true,
        instructions:
          'Open OneDrive, right-click your NoteCove folder → "Always keep on this device".',
      };
  }
}

async function pinICloud(sdPath: string): Promise<PinResult> {
  const errors: string[] = [];

  // Step 1: trigger immediate download of any evicted files
  try {
    await execFileAsync('brctl', ['download', sdPath]);
  } catch (err) {
    errors.push(`brctl download failed: ${String(err)}`);
  }

  // Step 2: mark directory as always-keep-local
  try {
    await execFileAsync('xattr', ['-w', 'com.apple.fileprovider.pinning', '1', sdPath]);
  } catch (err) {
    errors.push(`xattr pin failed: ${String(err)}`);
  }

  if (errors.length > 0) {
    return { success: false, needsManualAction: false, error: errors.join('; ') };
  }
  return { success: true, needsManualAction: false };
}

async function pinGDrive(sdPath: string): Promise<PinResult> {
  try {
    await execFileAsync('xattr', ['-w', 'com.google.drivefs.pinned', '1', sdPath]);
    return { success: true, needsManualAction: false };
  } catch (err) {
    return {
      success: false,
      needsManualAction: false,
      error: `xattr pin failed: ${String(err)}`,
    };
  }
}
