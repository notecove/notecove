/**
 * Application-level API: appState, config, shell, clipboard, profile, app
 */

import { ipcRenderer } from 'electron';

export const appStateApi = {
  get: (key: string): Promise<string | null> =>
    ipcRenderer.invoke('appState:get', key) as Promise<string | null>,
  set: (key: string, value: string): Promise<void> =>
    ipcRenderer.invoke('appState:set', key, value) as Promise<void>,
};

export const configApi = {
  getDatabasePath: (): Promise<string> =>
    ipcRenderer.invoke('config:getDatabasePath') as Promise<string>,
  setDatabasePath: (path: string): Promise<void> =>
    ipcRenderer.invoke('config:setDatabasePath', path) as Promise<void>,
  getLastSeenVersion: (): Promise<string | undefined> =>
    ipcRenderer.invoke('config:getLastSeenVersion') as Promise<string | undefined>,
  markVersionSeen: (version: string): Promise<void> =>
    ipcRenderer.invoke('config:markVersionSeen', version) as Promise<void>,
};

export const shellApi = {
  openExternal: (url: string): Promise<void> =>
    ipcRenderer.invoke('shell:openExternal', url) as Promise<void>,
  openPath: (path: string): Promise<string> =>
    ipcRenderer.invoke('shell:openPath', path) as Promise<string>,
};

export const clipboardApi = {
  writeText: (text: string): Promise<void> =>
    ipcRenderer.invoke('clipboard:writeText', text) as Promise<void>,
  readText: (): Promise<string> => ipcRenderer.invoke('clipboard:readText') as Promise<string>,
  /**
   * Write rich format to clipboard (HTML + plain text fallback)
   * This allows pasting as formatted content in rich text editors
   * while falling back to plain text in plain text contexts.
   */
  writeRich: (html: string, text: string): Promise<void> =>
    ipcRenderer.invoke('clipboard:writeRich', html, text) as Promise<void>,
};

export const profileApi = {
  getInfo: (): Promise<{
    profileId: string | null;
    profile: { id: string; name: string; isDev: boolean } | null;
    isDevBuild: boolean;
  }> => ipcRenderer.invoke('profile:getInfo'),
};

export const appApi = {
  getInfo: (): Promise<{
    version: string;
    isDevBuild: boolean;
    profileId: string | null;
    profileName: string | null;
    instanceId: string;
    commit?: string;
    buildDate?: string;
  }> => ipcRenderer.invoke('app:getInfo'),
  /**
   * Signal that the renderer has finished initial load and is ready to be shown.
   * Used to coordinate splash screen dismissal.
   */
  signalReady: (): void => {
    ipcRenderer.send('app:rendererReady');
  },

  /**
   * Claim the startup tip slot for this session. Returns true only for the first
   * window opened after app launch; subsequent windows get false and should skip
   * showing the tip automatically on mount.
   */
  claimStartupTip: (): Promise<boolean> =>
    ipcRenderer.invoke('app:claimStartupTip') as Promise<boolean>,

  /**
   * Claim the What's New (changelog) slot for this session. Returns true only
   * for the first window opened after app launch; subsequent windows (e.g. new
   * tabs) get false and must skip showing the changelog on mount.
   */
  claimStartupWhatsNew: (): Promise<boolean> =>
    ipcRenderer.invoke('app:claimStartupWhatsNew') as Promise<boolean>,

  /**
   * Claim the remote-install upgrade-nag prompt slot for this session. Returns
   * true only for the first window opened after app launch; subsequent windows
   * (e.g. new tabs) get false and must skip showing the prompt on mount.
   */
  claimStartupRemoteInstallNag: (): Promise<boolean> =>
    ipcRenderer.invoke('app:claimStartupRemoteInstallNag') as Promise<boolean>,

  /**
   * Listen for the main process requesting the Did You Know? dialog to be shown
   * (triggered by Help > Show Tip menu item). Returns a cleanup function.
   */
  onShowTip: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('didjaKnow:showTip', listener);
    return () => {
      ipcRenderer.removeListener('didjaKnow:showTip', listener);
    };
  },
};
