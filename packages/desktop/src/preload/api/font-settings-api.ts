/**
 * Font Settings API: font family change broadcasts and settings
 */

import { ipcRenderer } from 'electron';
import type { BodyFontFamily } from '@notecove/shared';

export const fontSettingsApi = {
  /**
   * Set the body font family. This saves to database and broadcasts to all windows.
   * Use this from Settings dialog to ensure all windows update.
   */
  set: (fontFamily: BodyFontFamily): Promise<void> =>
    ipcRenderer.invoke('font:set', fontFamily) as Promise<void>,

  /**
   * Listen for font family changes broadcast from main process.
   * Called when any window changes the font family.
   */
  onChanged: (callback: (fontFamily: BodyFontFamily) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, fontFamily: BodyFontFamily): void => {
      callback(fontFamily);
    };
    ipcRenderer.on('font:changed', listener);
    return () => {
      ipcRenderer.removeListener('font:changed', listener);
    };
  },
};
