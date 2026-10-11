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
