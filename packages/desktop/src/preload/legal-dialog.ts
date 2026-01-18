/**
 * Preload script for Legal Dialog
 *
 * Exposes minimal IPC methods needed for the legal acceptance dialog
 */

import { contextBridge, ipcRenderer, shell } from 'electron';

// Expose electron API to the legal dialog
contextBridge.exposeInMainWorld('electron', {
  ipcRenderer: {
    send: (channel: string, ...args: unknown[]) => {
      // Whitelist allowed channels
      const validChannels = ['legal-accept', 'legal-decline', 'open-external'];
      if (validChannels.includes(channel)) {
        ipcRenderer.send(channel, ...args);
      }
    },
    invoke: async (channel: string, ...args: unknown[]): Promise<unknown> => {
      // Whitelist allowed channels
      const validChannels = ['get-legal-urls'];
      if (validChannels.includes(channel)) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-return
        return await ipcRenderer.invoke(channel, ...args);
      }
      return null;
    },
  },
  openExternal: (url: string) => {
    void shell.openExternal(url);
  },
});
