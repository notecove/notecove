/**
 * Preload script for Splash Window
 *
 * Exposes minimal IPC listener for receiving startup stage updates.
 */

import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('splashAPI', {
  onUpdate: (callback: (state: unknown) => void) => {
    ipcRenderer.on('splash:update', (_event, state: unknown) => {
      callback(state);
    });
  },
});
