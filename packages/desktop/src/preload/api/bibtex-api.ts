/**
 * BibTeX preload API
 *
 * Exposes per-SD BibTeX settings IPC operations to the renderer process.
 */

import { ipcRenderer } from 'electron';

export const bibtexApi = {
  getSettings: (sdId: string): Promise<{ bibPath: string | null }> =>
    ipcRenderer.invoke('bibtex:getSettings', sdId) as Promise<{ bibPath: string | null }>,

  setSettings: (sdId: string, bibPath: string | null): Promise<void> =>
    ipcRenderer.invoke('bibtex:setSettings', sdId, bibPath) as Promise<void>,

  selectFile: (defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke('bibtex:selectFile', defaultPath) as Promise<string | null>,
};
