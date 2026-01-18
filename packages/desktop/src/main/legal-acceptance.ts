/**
 * Legal Terms Acceptance Handler
 *
 * Checks if user has accepted the current legal terms version and shows
 * a dialog if acceptance is needed. Runs before profile selection.
 */

import { BrowserWindow, app } from 'electron';
import { getCurrentLegalVersion } from '@notecove/shared/src/constants/legal';
import type { ConfigManager } from './config/manager';
import { logLegal } from './legal-config';
import { join } from 'path';

export interface LegalAcceptanceResult {
  accepted: boolean;
  version: string;
}

/**
 * Check if the user has accepted the current legal terms version
 *
 * @param configManager - Config manager instance
 * @returns Acceptance status and version
 */
export async function checkLegalAcceptance(
  configManager: ConfigManager
): Promise<LegalAcceptanceResult> {
  const currentVersion = getCurrentLegalVersion();
  logLegal('Checking legal acceptance', { currentVersion });

  // Load config to get accepted version
  const config = await configManager.load();
  const acceptedVersion = config.acceptedTermsVersion;

  logLegal('Stored accepted version', { acceptedVersion });

  const accepted = acceptedVersion === currentVersion;

  if (!accepted) {
    logLegal('Legal terms not accepted or version mismatch', {
      acceptedVersion,
      currentVersion,
    });
  }

  return {
    accepted,
    version: currentVersion,
  };
}

/**
 * Store the user's acceptance of legal terms
 *
 * @param configManager - Config manager instance
 * @param version - Version being accepted
 */
export async function storeLegalAcceptance(
  configManager: ConfigManager,
  version: string
): Promise<void> {
  logLegal('Storing legal acceptance', { version });

  const config = await configManager.load();
  config.acceptedTermsVersion = version;
  await configManager.save(config);

  logLegal('Legal acceptance stored successfully');
}

/**
 * Show legal acceptance dialog and wait for user response
 *
 * @param version - Current legal terms version
 * @returns True if user accepted, false if declined
 */
export async function showLegalDialog(version: string): Promise<boolean> {
  logLegal('Showing legal acceptance dialog', { version });

  return new Promise((resolve) => {
    let resolved = false;

    const window = new BrowserWindow({
      width: 600,
      height: 500,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      title: 'Terms and Privacy Notice',
      webPreferences: {
        preload: join(__dirname, '../preload/legal-dialog.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    // Load the legal dialog HTML
    const isDev = !app.isPackaged;
    if (isDev) {
      // In development, serve from file system
      void window.loadFile(join(__dirname, '../../src/renderer/legal-dialog/index.html'));
    } else {
      // In production, serve from packaged app
      void window.loadFile(join(__dirname, '../renderer/legal-dialog/index.html'));
    }

    // Handle user response
    window.webContents.on('ipc-message', (_event, channel) => {
      if (resolved) return;

      if (channel === 'legal-accept') {
        logLegal('User accepted legal terms');
        resolved = true;
        window.close();
        resolve(true);
      } else if (channel === 'legal-decline') {
        logLegal('User declined legal terms');
        resolved = true;
        window.close();
        resolve(false);
      }
    });

    // Handle window close without response (treat as decline)
    window.on('closed', () => {
      if (!resolved) {
        logLegal('Legal dialog closed without response');
        resolved = true;
        resolve(false);
      }
    });
  });
}

/**
 * Check legal acceptance and show dialog if needed
 *
 * This is the main entry point for legal acceptance checking.
 * Call this before profile selection during app startup.
 *
 * @param configManager - Config manager instance
 * @returns True if user accepted (or already accepted), false if declined
 */
export async function ensureLegalAcceptance(configManager: ConfigManager): Promise<boolean> {
  const { accepted, version } = await checkLegalAcceptance(configManager);

  if (accepted) {
    logLegal('Legal terms already accepted', { version });
    return true;
  }

  // Show dialog and wait for response
  const userAccepted = await showLegalDialog(version);

  if (userAccepted) {
    await storeLegalAcceptance(configManager, version);
    return true;
  }

  // User declined
  logLegal('User declined legal terms - exiting application');
  return false;
}
