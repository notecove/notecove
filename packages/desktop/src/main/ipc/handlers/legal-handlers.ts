/**
 * IPC Handlers for Legal Dialog
 */

import { ipcMain, shell } from 'electron';
import { getLegalUrls } from '../../legal-config';

/**
 * Register legal-related IPC handlers
 */
export function registerLegalHandlers(): void {
  // Handle request for legal URLs
  ipcMain.handle('get-legal-urls', () => {
    return getLegalUrls();
  });

  // Handle open external URL
  ipcMain.on('open-external', (_event, url: string) => {
    if (url && typeof url === 'string') {
      void shell.openExternal(url);
    }
  });
}
