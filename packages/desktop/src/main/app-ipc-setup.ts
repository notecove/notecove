/**
 * IPC Handler Registration
 *
 * Registers simple IPC handlers that don't require complex setup.
 * Complex handlers (like SD initialization) remain in index.ts.
 */

import { materializeForExternal } from './storage/decrypted-temp-service';
import { ipcMain, shell, clipboard, ClipboardItem } from 'electron';
import * as path from 'path';
import { isAllowedAppSchemeUrl } from '@notecove/shared';
import { getProfileStorage } from './profile-picker';

// Session-level: track which webContents ID claimed the startup tip.
// Using the window's ID (not a boolean) lets React StrictMode re-invoke the
// effect from the same window without losing the claim, while other windows
// still get false.
let startupTipWindowId: number | null = null;

// Session-level: same idea for the What's New (changelog) dialog. The version
// check runs on every window/tab mount, and macOS native tabs are separate
// windows — without this guard, each new tab re-shows the changelog. Only the
// first window per session gets the claim; new tabs are denied.
let startupWhatsNewWindowId: number | null = null;

// Session-level: same idea for the remote-install upgrade-nag prompt. Only the
// first window per session gets the claim, so opening a new tab never re-shows
// the prompt for installs that are already known to be stale.
let startupRemoteInstallNagWindowId: number | null = null;

export type BuildInfo = { isNightly: false } | { isNightly: true; commit: string; date: string };

interface IPCSetupDependencies {
  selectedProfileId: string | null;
  instanceId: string;
  isPackaged: boolean;
  appVersion: string;
  appDataDir: string;
  buildInfo: BuildInfo;
  /** Returns all registered storage directory paths. Used for path validation. */
  getAllStorageDirPaths?: () => Promise<string[]> | string[];
}

/**
 * Register basic IPC handlers for profile info, app info, clipboard, etc.
 */
export function registerBasicIPCHandlers(deps: IPCSetupDependencies): void {
  const { selectedProfileId, instanceId, isPackaged, appVersion, appDataDir, buildInfo } = deps;

  // Register profile debug IPC handler for DevTools inspection
  ipcMain.handle('profile:getInfo', async () => {
    const profileStorage = getProfileStorage(appDataDir);
    const config = await profileStorage.loadProfiles();
    const currentProfile = config.profiles.find((p) => p.id === selectedProfileId) ?? null;
    return {
      profileId: selectedProfileId,
      profile: currentProfile,
      isDevBuild: !isPackaged,
    };
  });

  // Register app info IPC handler for titlebar and About dialog
  ipcMain.handle('app:getInfo', async () => {
    const profileStorage = getProfileStorage(appDataDir);
    const config = await profileStorage.loadProfiles();
    const currentProfile = config.profiles.find((p) => p.id === selectedProfileId) ?? null;
    return {
      version: appVersion,
      isDevBuild: !isPackaged,
      profileId: selectedProfileId,
      profileName: currentProfile?.name ?? null,
      instanceId,
      ...(buildInfo.isNightly ? { commit: buildInfo.commit, buildDate: buildInfo.date } : {}),
    };
  });

  // Register shell IPC handler for opening external URLs (for About dialog license link)
  ipcMain.handle('shell:openExternal', async (_event, url: string) => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error(`Invalid URL: ${url}`);
    }
    const scheme = parsedUrl.protocol.toLowerCase();
    const isWebScheme = scheme === 'http:' || scheme === 'https:';
    const isAppScheme = isAllowedAppSchemeUrl(url);
    if (!isWebScheme && !isAppScheme) {
      throw new Error(
        `Blocked URL scheme: ${scheme}. Only http:, https:, and allowed app schemes are permitted.`
      );
    }
    await shell.openExternal(url);
  });

  // Register shell IPC handler for opening local files in default app
  ipcMain.handle('shell:openPath', async (_event, filePath: string) => {
    if (deps.getAllStorageDirPaths) {
      const resolved = path.resolve(filePath);
      const sdPaths = await Promise.resolve(deps.getAllStorageDirPaths());
      const isWithinSD = sdPaths.some(
        (sdPath) => resolved === sdPath || resolved.startsWith(sdPath + path.sep)
      );
      if (!isWithinSD) {
        throw new Error(`Access denied: path is not within a registered storage directory.`);
      }
    }
    return await shell.openPath(await materializeForExternal(filePath));
  });

  // Claim the startup tip slot — only the first window per session gets it.
  // Tracking by sender ID lets the same window re-claim (React StrictMode double-invoke),
  // while other windows still get false.
  ipcMain.handle('app:claimStartupTip', (event) => {
    const senderId = event.sender.id;
    if (startupTipWindowId === null) {
      startupTipWindowId = senderId;
      return true;
    }
    return startupTipWindowId === senderId;
  });

  // Claim the What's New (changelog) slot — only the first window per session
  // gets it, so opening a new tab never re-shows the changelog. Tracking by
  // sender ID lets the same window re-claim (React StrictMode double-invoke or
  // a window reload that preserves the webContents id), while other windows
  // still get false.
  ipcMain.handle('app:claimStartupWhatsNew', (event) => {
    const senderId = event.sender.id;
    if (startupWhatsNewWindowId === null) {
      startupWhatsNewWindowId = senderId;
      return true;
    }
    return startupWhatsNewWindowId === senderId;
  });

  // Claim the remote-install upgrade-nag prompt slot — only the first window
  // per session gets it, mirroring app:claimStartupWhatsNew above.
  ipcMain.handle('app:claimStartupRemoteInstallNag', (event) => {
    const senderId = event.sender.id;
    if (startupRemoteInstallNagWindowId === null) {
      startupRemoteInstallNagWindowId = senderId;
      return true;
    }
    return startupRemoteInstallNagWindowId === senderId;
  });

  // Register clipboard IPC handlers (for copy functionality and testing)
  ipcMain.handle('clipboard:writeText', async (_event, text: string) => {
    await clipboard.writeText(text);
  });

  ipcMain.handle('clipboard:readText', async () => {
    return await clipboard.readText();
  });

  // Rich clipboard format (HTML + plain text fallback)
  ipcMain.handle('clipboard:writeRich', async (_event, html: string, text: string) => {
    await clipboard.write([
      new ClipboardItem({
        'text/html': html,
        'text/plain': text,
      }),
    ]);
  });
}
