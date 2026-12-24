/**
 * Legal Terms Acceptance Handler
 *
 * Checks if user has accepted the current legal terms version and shows
 * a dialog if acceptance is needed. Runs before profile selection.
 */

import { BrowserWindow, app } from 'electron';
import { getCurrentLegalVersion } from '@notecove/shared/constants/legal';
import type { ConfigManager } from './config/manager';
import { logLegal } from './legal-config';
import { setStartupTransition } from './app-lifecycle';
import { join } from 'path';

/**
 * Check if app is running from dist-electron/main
 */
function isAppPathInDistElectronMain(): boolean {
  return app.getAppPath().includes('dist-electron/main');
}

/**
 * Get the path to the legal dialog HTML file
 */
function getLegalDialogRendererPath(): string {
  if (isAppPathInDistElectronMain()) {
    return join(app.getAppPath(), '..', 'renderer/legal-dialog/index.html');
  }
  return join(app.getAppPath(), 'dist-electron/renderer/legal-dialog/index.html');
}

/**
 * Get the path to the legal dialog preload script
 */
function getLegalDialogPreloadPath(): string {
  if (isAppPathInDistElectronMain()) {
    return join(app.getAppPath(), '..', 'preload/legal-dialog.js');
  }
  return join(app.getAppPath(), 'dist-electron/preload/legal-dialog.js');
}

interface LegalAcceptanceResult {
  accepted: boolean;
  version: string;
}

/**
 * Check if the user has accepted the current legal terms version
 *
 * @param configManager - Config manager instance
 * @returns Acceptance status and version
 */
async function checkLegalAcceptance(configManager: ConfigManager): Promise<LegalAcceptanceResult> {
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
async function storeLegalAcceptance(configManager: ConfigManager, version: string): Promise<void> {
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
async function showLegalDialog(version: string): Promise<boolean> {
  logLegal('Showing legal acceptance dialog', { version });

  return new Promise((resolve) => {
    let resolved = false;

    const window = new BrowserWindow({
      width: 600,
      height: 650,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      title: 'Terms and Privacy Notice',
      webPreferences: {
        preload: getLegalDialogPreloadPath(),
        // Required: the bundled preload requires a shared chunk (./index.js), which a
        // sandboxed preload can't do. Without it window.electron is undefined and the
        // Accept/Decline buttons do nothing (seen on Windows).
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    // Load the legal dialog HTML
    const isDev = !app.isPackaged;
    if (process.env['NODE_ENV'] === 'test' || !isDev || !process.env['ELECTRON_RENDERER_URL']) {
      void window.loadFile(getLegalDialogRendererPath());
    } else {
      void window.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/legal-dialog/index.html`);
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

  // The dialog closes itself on accept, briefly leaving zero windows open. On
  // Linux/Windows window-all-closed would quit the app, so the startup-transition
  // guard must be on before the dialog is shown. (Declining quits explicitly.)
  setStartupTransition(true);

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
