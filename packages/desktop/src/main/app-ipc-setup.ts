/**
 * IPC Handler Registration
 *
 * Registers simple IPC handlers that don't require complex setup.
 * Complex handlers (like SD initialization) remain in index.ts.
 */

import { ipcMain, shell, clipboard } from 'electron';
import * as path from 'path';
import type { WebServerManager } from './web-server/manager';
import { getProfileStorage } from './profile-picker';

export type BuildInfo = { isNightly: false } | { isNightly: true; commit: string; date: string };

export interface IPCSetupDependencies {
  selectedProfileId: string | null;
  instanceId: string;
  isPackaged: boolean;
  appVersion: string;
  appDataDir: string;
  webServerManager: WebServerManager | null;
  createMenu: () => void;
  buildInfo: BuildInfo;
  /** Returns all registered storage directory paths. Used for path validation. */
  getAllStorageDirPaths?: () => Promise<string[]> | string[];
}

/**
 * Register basic IPC handlers for profile info, app info, clipboard, etc.
 */
export function registerBasicIPCHandlers(deps: IPCSetupDependencies): void {
  const {
    selectedProfileId,
    instanceId,
    isPackaged,
    appVersion,
    appDataDir,
    webServerManager,
    createMenu,
    buildInfo,
  } = deps;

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
    if (scheme !== 'http:' && scheme !== 'https:') {
      throw new Error(`Blocked URL scheme: ${scheme}. Only http: and https: are allowed.`);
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
    return await shell.openPath(filePath);
  });

  // Register clipboard IPC handlers (for copy functionality and testing)
  ipcMain.handle('clipboard:writeText', (_event, text: string) => {
    clipboard.writeText(text);
  });

  ipcMain.handle('clipboard:readText', () => {
    return clipboard.readText();
  });

  // Rich clipboard format (HTML + plain text fallback)
  ipcMain.handle('clipboard:writeRich', (_event, html: string, text: string) => {
    clipboard.write({
      html,
      text,
    });
  });

  // Register web server IPC handlers
  ipcMain.handle('webServer:start', async (_event, port?: number) => {
    if (!webServerManager) {
      throw new Error('WebServerManager not initialized');
    }
    const status = await webServerManager.start(port);
    createMenu(); // Refresh menu to update label
    return status;
  });

  ipcMain.handle('webServer:stop', async () => {
    if (!webServerManager) {
      throw new Error('WebServerManager not initialized');
    }
    await webServerManager.stop();
    createMenu(); // Refresh menu to update label
  });

  ipcMain.handle('webServer:getStatus', () => {
    if (!webServerManager) {
      return {
        running: false,
        port: 8765,
        url: null,
        token: null,
        connectedClients: 0,
        localhostOnly: false,
        tlsMode: 'self-signed' as const,
        tlsEnabled: true,
      };
    }
    return webServerManager.getStatus();
  });

  ipcMain.handle('webServer:getSettings', () => {
    if (!webServerManager) {
      return {
        port: 8765,
        localhostOnly: false,
        tlsMode: 'self-signed' as const,
        customCertPath: undefined,
        customKeyPath: undefined,
      };
    }
    return webServerManager.getSettings();
  });

  ipcMain.handle(
    'webServer:setSettings',
    async (
      _event,
      settings: {
        port?: number;
        localhostOnly?: boolean;
        tlsMode?: 'off' | 'self-signed' | 'custom';
        customCertPath?: string;
        customKeyPath?: string;
      }
    ) => {
      if (!webServerManager) {
        throw new Error('WebServerManager not initialized');
      }
      await webServerManager.setSettings(settings);
    }
  );

  ipcMain.handle('webServer:regenerateToken', async () => {
    if (!webServerManager) {
      throw new Error('WebServerManager not initialized');
    }
    return await webServerManager.regenerateToken();
  });

  ipcMain.handle('webServer:getConnectedClients', () => {
    if (!webServerManager) {
      return [];
    }
    return webServerManager.getConnectedClients();
  });

  ipcMain.handle('webServer:disconnectClient', (_event, clientId: string) => {
    if (!webServerManager) {
      return false;
    }
    return webServerManager.disconnectClient(clientId);
  });

  ipcMain.handle('webServer:disconnectAllClients', () => {
    if (!webServerManager) {
      return;
    }
    webServerManager.disconnectAllClients();
  });

  ipcMain.handle('webServer:getCertificateInfo', () => {
    if (!webServerManager) {
      return null;
    }
    return webServerManager.getCertificateInfo();
  });
}
