/**
 * Safe Broadcast Utility
 *
 * Broadcasts IPC messages to all Electron renderer windows, safely skipping
 * any windows that are being destroyed. This prevents "webContents.send on
 * destroyed window" errors during async operations.
 *
 * Use this instead of direct BrowserWindow.getAllWindows().forEach() patterns.
 */

import { BrowserWindow } from 'electron';

/**
 * Send an IPC message to all open renderer windows, skipping destroyed ones.
 */
export function safeBroadcast(channel: string, ...args: unknown[]): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(channel, ...args);
    }
  }
}
