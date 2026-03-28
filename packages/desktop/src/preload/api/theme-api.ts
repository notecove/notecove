/**
 * Theme API: theme change broadcasts and settings
 */

import { ipcRenderer } from 'electron';

type ThemePresetId = 'light' | 'vs-code-dark' | 'github-dark' | 'warm-dark' | 'high-contrast';

export const themeApi = {
  /**
   * Set the theme preset. This saves to database and broadcasts to all windows.
   * Use this from Settings dialog to ensure all windows update.
   */
  set: (presetId: ThemePresetId): Promise<void> =>
    ipcRenderer.invoke('theme:set', presetId) as Promise<void>,

  /**
   * Listen for theme changes broadcast from main process.
   * Called when any window changes the theme (via menu or Settings).
   */
  onChanged: (callback: (presetId: ThemePresetId) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, presetId: ThemePresetId): void => {
      callback(presetId);
    };
    ipcRenderer.on('theme:changed', listener);
    return () => {
      ipcRenderer.removeListener('theme:changed', listener);
    };
  },
};
