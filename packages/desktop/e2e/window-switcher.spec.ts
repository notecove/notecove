/**
 * E2E Tests: window switcher (GH #41)
 *
 * Cmd/Ctrl+Shift+K opens a searchable list of open windows; Enter raises the chosen one.
 * The Window menu also lists one item per window.
 *
 * Under Playwright the app is not the frontmost OS application, so
 * `BrowserWindow.getFocusedWindow()` is null and focus state cannot be asserted. We
 * therefore send `menu:window-switcher` to the window directly (the accelerator itself is
 * covered by menu.test.ts) and assert which window main raised through the NODE_ENV=test
 * seam `globalThis.__notecoveLastRaisedWindowId`.
 */

import { test, expect, type Page } from './fixtures';
import { cliRequest, getFirstSdId, getTestSocketPath } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { clickMenu } from './utils/app-menu';
import type { ElectronApplication } from 'playwright';

async function createNote(socket: string, sdId: string, title: string): Promise<string> {
  const res = await cliRequest(socket, 'POST', '/cli/notes', {
    sdId,
    content: `# ${title}\n\nbody\n`,
  });
  expect(res.statusCode).toBe(200);
  return (
    (res.body as { id?: string; noteId?: string }).id ?? (res.body as { noteId: string }).noteId
  );
}

async function openSwitcher(app: ElectronApplication, page: Page): Promise<void> {
  const target = await page.evaluate(() => window.location.href);
  await app.evaluate(({ BrowserWindow }, href) => {
    const win = BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents.getURL() === href
    );
    win?.webContents.send('menu:window-switcher');
  }, target);
}

test.describe('Window switcher (GH #41)', () => {
  test.setTimeout(120000);

  test('lists windows, filters by title, and Enter raises the chosen window', async ({
    launchInstance,
  }) => {
    const name = `win-switch-${Date.now()}`;
    const { window, app } = await launchInstance({ name, timeout: 60000 });
    await waitForEditorReady(window, { timeout: 30000 });
    const sdId = await getFirstSdId(window);
    const title = `Switch Target ${Date.now()}`;
    const noteId = await createNote(getTestSocketPath(name), sdId, title);

    const created = app.waitForEvent('window', { timeout: 15000 });
    await window.evaluate((id) => window.electronAPI.window.openNoteInNewWindow(id), noteId);
    const second = await created;
    await second.waitForLoadState('domcontentloaded');
    await expect.poll(() => second.title(), { timeout: 20000 }).toContain(title);

    await openSwitcher(app, window);
    const dialog = window.getByRole('dialog', { name: /switch window/i });
    await expect(dialog).toBeVisible({ timeout: 10000 });
    await expect(dialog.getByRole('option')).toHaveCount(2);

    await window.getByRole('combobox').fill(title.slice(0, 12).toLowerCase());
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await expect(dialog.getByRole('option')).toContainText(title);

    const expectedId = await app.evaluate(
      ({ BrowserWindow }, t) =>
        BrowserWindow.getAllWindows().find((w) => w.getTitle().includes(t))?.id ?? -1,
      title
    );
    expect(expectedId).toBeGreaterThan(0);

    await window.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect
      .poll(() =>
        app.evaluate(
          () =>
            (globalThis as unknown as { __notecoveLastRaisedWindowId?: number })
              .__notecoveLastRaisedWindowId
        )
      )
      .toBe(expectedId);
  });

  test('Escape closes the switcher without raising anything', async ({ launchInstance }) => {
    const name = `win-switch-esc-${Date.now()}`;
    const { window, app } = await launchInstance({ name, timeout: 60000 });
    await waitForEditorReady(window, { timeout: 30000 });

    await openSwitcher(app, window);
    const dialog = window.getByRole('dialog', { name: /switch window/i });
    await expect(dialog).toBeVisible({ timeout: 10000 });
    await window.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    const raised = await app.evaluate(
      () =>
        (globalThis as unknown as { __notecoveLastRaisedWindowId?: number })
          .__notecoveLastRaisedWindowId
    );
    expect(raised).toBeUndefined();
  });

  test('Window menu has one item per window plus Switch Window...', async ({ launchInstance }) => {
    const name = `win-switch-menu-${Date.now()}`;
    const { window, app } = await launchInstance({ name, timeout: 60000 });
    await waitForEditorReady(window, { timeout: 30000 });

    const labels = await app.evaluate(({ Menu }) => {
      const windowMenu = Menu.getApplicationMenu()?.items.find((i) => i.label === 'Window');
      return windowMenu?.submenu?.items.map((i) => i.label) ?? [];
    });
    expect(labels).toContain('Switch Window...');
    const windowItems = await app.evaluate(({ Menu }) => {
      const windowMenu = Menu.getApplicationMenu()?.items.find((i) => i.label === 'Window');
      return windowMenu?.submenu?.items.filter((i) => i.type === 'checkbox').length ?? 0;
    });
    expect(windowItems).toBe(1);
  });

  test('real menu items: Switch Window... opens the switcher, a window item raises its window', async ({
    launchInstance,
  }) => {
    const name = `win-switch-real-menu-${Date.now()}`;
    const { window, app } = await launchInstance({ name, timeout: 60000 });
    await waitForEditorReady(window, { timeout: 30000 });

    // The accelerator is what the user presses; Playwright cannot press native
    // accelerators, so check it on the real menu item and invoke the real click handler
    // (no focused window under Playwright: exercises the fallback target).
    const accelerator = await app.evaluate(({ Menu }) => {
      const windowMenu = Menu.getApplicationMenu()?.items.find((i) => i.label === 'Window');
      return windowMenu?.submenu?.items.find((i) => i.label === 'Switch Window...')?.accelerator;
    });
    expect(accelerator).toBe('CmdOrCtrl+Shift+K');

    await clickMenu(app, ['Window', 'Switch Window...']);
    const dialog = window.getByRole('dialog', { name: /switch window/i });
    await expect(dialog).toBeVisible({ timeout: 10000 });
    await window.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    const listed = await window.evaluate(() => window.electronAPI.windows.list());
    expect(listed).toHaveLength(1);
    const mainId = listed[0]!.id;
    // Find-and-click the window's checkbox item atomically: the item's label tracks the
    // window title, which updates asynchronously in the renderer, so reading the label and
    // clicking it by that label in a separate round-trip (clickMenu) can straddle a title
    // update and miss.
    const itemLabel = await app.evaluate(({ Menu }) => {
      const windowMenu = Menu.getApplicationMenu()?.items.find((i) => i.label === 'Window');
      const item = windowMenu?.submenu?.items.find((i) => i.type === 'checkbox');
      if (!item) return '';
      item.click();
      return item.label;
    });
    expect(itemLabel).not.toBe('');
    await expect
      .poll(() =>
        app.evaluate(
          () =>
            (globalThis as unknown as { __notecoveLastRaisedWindowId?: number })
              .__notecoveLastRaisedWindowId
        )
      )
      .toBe(mainId);
  });
});
