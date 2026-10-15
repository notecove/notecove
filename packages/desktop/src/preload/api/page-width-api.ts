/**
 * Page Width API: per-item wide page mode and the default page width
 */

import { ipcRenderer } from 'electron';
import type { PageWidth } from '@notecove/shared';

export interface PageWidthChange {
  /** null means the default page width changed */
  itemId: string | null;
  width: PageWidth;
}

export const pageWidthApi = {
  /** Set the page width for one note/task. Saves locally and broadcasts to all windows. */
  setItem: (itemId: string, width: PageWidth): Promise<void> =>
    ipcRenderer.invoke('pageWidth:setItem', itemId, width) as Promise<void>,

  /** Set the default page width for items without a per-item choice. */
  setDefault: (width: PageWidth): Promise<void> =>
    ipcRenderer.invoke('pageWidth:setDefault', width) as Promise<void>,

  /** Listen for page width changes broadcast from the main process. */
  onChanged: (callback: (data: PageWidthChange) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: PageWidthChange): void => {
      callback(data);
    };
    ipcRenderer.on('pageWidth:changed', listener);
    return () => {
      ipcRenderer.removeListener('pageWidth:changed', listener);
    };
  },
};
