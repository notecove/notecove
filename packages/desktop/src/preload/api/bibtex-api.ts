/**
 * BibTeX preload API
 *
 * Exposes per-SD BibTeX settings and DOI lookup IPC operations to the renderer process.
 */

import { ipcRenderer } from 'electron';
import type { CrossRefResult } from '../types/bibtex-types';

export const bibtexApi = {
  getSettings: (sdId: string): Promise<{ bibPath: string | null; citationStyle: string }> =>
    ipcRenderer.invoke('bibtex:getSettings', sdId) as Promise<{
      bibPath: string | null;
      citationStyle: string;
    }>,

  setSettings: (sdId: string, bibPath: string | null, citationStyle?: string): Promise<void> =>
    ipcRenderer.invoke('bibtex:setSettings', sdId, bibPath, citationStyle) as Promise<void>,

  selectFile: (defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke('bibtex:selectFile', defaultPath) as Promise<string | null>,

  reload: (sdId: string): Promise<void> =>
    ipcRenderer.invoke('bibtex:reload', sdId) as Promise<void>,

  lookupDOI: (doi: string): Promise<CrossRefResult | null> =>
    ipcRenderer.invoke('doi:lookup', doi) as Promise<CrossRefResult | null>,
};
