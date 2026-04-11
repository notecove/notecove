/**
 * Preload script for Splash Window
 *
 * Exposes minimal IPC listener for receiving startup stage updates.
 */

import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('splashAPI', {
  onUpdate: (callback: (state: unknown) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown): void => {
      callback(state);
    };
    ipcRenderer.on('splash:update', listener);
    return () => {
      ipcRenderer.removeListener('splash:update', listener);
    };
  },
});
