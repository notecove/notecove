/**
 * Click an application menu item by label path, e.g. ['Tools', 'Advanced', 'Sync Status'].
 * Runs in the Electron main process, so it works without the native menu being visible.
 */

import type { ElectronApplication } from 'playwright';

export const clickMenu = async (app: ElectronApplication, path: string[]): Promise<void> => {
  await app.evaluate(({ Menu }, labels) => {
    let items = Menu.getApplicationMenu()?.items ?? [];
    for (const [i, label] of labels.entries()) {
      const item = items.find((m) => m.label === label);
      if (!item) throw new Error(`Menu item not found: ${labels.slice(0, i + 1).join(' > ')}`);
      if (i === labels.length - 1) item.click();
      else items = item.submenu?.items ?? [];
    }
  }, path);
};

/**
 * Send a menu IPC event (e.g. 'menu:print') directly to every open window, the same way
 * safeBroadcast does in the main process. Playwright can't intercept Electron's native menu
 * system (it's handled by the main process, not the renderer), so tests trigger the
 * corresponding IPC event instead of the real accelerator/menu click.
 *
 * In headless E2E test mode windows are never shown (GH#56, avoids stealing OS focus), so
 * win.isVisible() is always false here — it can't be used to skip hidden pool windows.
 * WindowPool itself is disabled when NODE_ENV==='test' (see main/index.ts), so there are no
 * pool windows to skip in test mode anyway.
 */
export const sendMenuEvent = async (app: ElectronApplication, channel: string): Promise<void> => {
  await app.evaluate(({ BrowserWindow }, evt) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(evt);
      }
    }
  }, channel);
};

/** Count currently open (not-yet-destroyed) Electron windows. */
export const windowCount = async (app: ElectronApplication): Promise<number> => {
  return app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
};
