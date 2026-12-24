/**
 * E2E tests for browser-like tab support (macOS native tabs)
 *
 * Each macOS native tab is a separate BrowserWindow in Electron.
 * We use `app.windows().length` to count tabs.
 */

import { _electron as electron } from '@playwright/test';
import { test, expect } from './fixtures';
import { waitForAppReady, waitForNoteCreated, RELOAD_SETTLE_MS } from './utils/e2e-wait-helpers';
import { MAIN_PATH, clearMacOSSavedState } from './fixtures';

test.describe('Browser tabs (macOS native tabs)', () => {
  test.skip(process.platform !== 'darwin', 'Tabs are macOS-only');

  test('window.newTab() opens a new window', async ({ launchInstance, storageDir }) => {
    const { app, window } = await launchInstance({
      storageDir,
      name: 'tabs-new-tab',
      timeout: 60000,
    });
    await waitForAppReady(window);

    const initialWindowCount = app.windows().length;
    const anchorBw = await app.browserWindow(window);
    const boundsBefore = await anchorBw.evaluate((w) => w.getBounds());
    const windowPromise = app.waitForEvent('window', { timeout: 10000 });

    // Invoke via preload API — fails (RED) until window:newTab is implemented
    await window.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (window as any).electronAPI.window.newTab();
    });

    await windowPromise;

    expect(app.windows().length).toBe(initialWindowCount + 1);

    // gh#90: opening a new tab must not zoom/maximize the anchor window.
    expect(await anchorBw.evaluate((w) => w.isMaximized())).toBe(false);
    expect(await anchorBw.evaluate((w) => w.getBounds())).toEqual(boundsBefore);
  });

  test('Cmd+T (native new-tab) opens a new tab', async ({ launchInstance, storageDir }) => {
    const { app, window } = await launchInstance({
      storageDir,
      name: 'tabs-cmd-t',
      timeout: 60000,
    });
    await waitForAppReady(window);

    const initialWindowCount = app.windows().length;
    const anchorBw = await app.browserWindow(window);
    const boundsBefore = await anchorBw.evaluate((w) => w.getBounds());
    const windowPromise = app.waitForEvent('window', { timeout: 10000 });

    // Once a window sets a tabbingIdentifier, macOS owns the Cmd+T accelerator
    // (and the tab-bar "+" button) and routes them through native tabbing, which
    // emits the app-level 'new-window-for-tab' event rather than a renderer
    // keystroke. Playwright can't deliver that OS-level translation in a headless
    // run, so trigger the exact event the OS would — this exercises the app's
    // handler that actually creates the tab.
    await app.evaluate(({ app: electronApp }) => {
      electronApp.emit('new-window-for-tab');
    });

    await windowPromise;

    expect(app.windows().length).toBe(initialWindowCount + 1);

    // gh#90: opening a new tab must not zoom/maximize the anchor window.
    expect(await anchorBw.evaluate((w) => w.isMaximized())).toBe(false);
    expect(await anchorBw.evaluate((w) => w.getBounds())).toEqual(boundsBefore);
  });

  test('double-clicking a note opens a new minimal-layout tab (openIn = tab)', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      name: 'tabs-note-dblclick',
      timeout: 60000,
    });
    await waitForAppReady(window);

    // Create a note
    const createButton = window.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(window);

    const initialWindowCount = app.windows().length;
    const anchorBw = await app.browserWindow(window);
    const boundsBefore = await anchorBw.evaluate((w) => w.getBounds());
    const windowPromise = app.waitForEvent('window', { timeout: 10000 });

    const notesList = window.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('[data-testid="note-list-item"]').first();
    await firstNote.dblclick();

    const newPage = await windowPromise;

    expect(app.windows().length).toBe(initialWindowCount + 1);

    // gh#90: opening a new tab must not zoom/maximize the anchor window.
    expect(await anchorBw.evaluate((w) => w.isMaximized())).toBe(false);
    expect(await anchorBw.evaluate((w) => w.getBounds())).toEqual(boundsBefore);

    // New window uses the minimal layout (editor only), not the squished three-panel layout
    await expect(newPage.locator('.ProseMirror').first()).toBeVisible({ timeout: 10000 });
    await expect(newPage.locator('#middle-panel')).toHaveCount(0);

    // ...but is still part of the native tab group
    const bw = await app.browserWindow(newPage);
    const tabbingIdentifier = await bw.evaluate((w) => w.tabbingIdentifier);
    expect(tabbingIdentifier).toBe('notecove-main');
  });

  test('context menu "Open in new tab" opens a new full-window tab', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      name: 'tabs-note-ctx-menu',
      timeout: 60000,
    });
    await waitForAppReady(window);

    const createButton = window.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(window);

    const initialWindowCount = app.windows().length;
    const anchorBw = await app.browserWindow(window);
    const boundsBefore = await anchorBw.evaluate((w) => w.getBounds());
    const windowPromise = app.waitForEvent('window', { timeout: 10000 });

    const notesList = window.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('[data-testid="note-list-item"]').first();
    await firstNote.click({ button: 'right' });

    // Fails (RED) until "Open in new tab" menu item is added
    const menuItem = window.locator('li[role="menuitem"]', { hasText: 'Open in new tab' });
    await expect(menuItem).toBeVisible({ timeout: 3000 });
    await menuItem.click();

    await windowPromise;

    expect(app.windows().length).toBe(initialWindowCount + 1);

    // gh#90: opening a new tab must not zoom/maximize the anchor window.
    expect(await anchorBw.evaluate((w) => w.isMaximized())).toBe(false);
    expect(await anchorBw.evaluate((w) => w.getBounds())).toEqual(boundsBefore);
  });

  test('tabs are restored after app restart, regrouped as real native tabs with the previously-selected tab re-selected', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window, userDataDir } = await launchInstance({
      storageDir,
      name: 'tabs-persistence',
      timeout: 60000,
    });
    await waitForAppReady(window);

    // Open two additional tabs
    await window.evaluate(() => (window as any).electronAPI.window.newTab());
    await app.waitForEvent('window', { timeout: 10000 });
    await window.evaluate(() => (window as any).electronAPI.window.newTab());
    await app.waitForEvent('window', { timeout: 10000 });

    const tabCountBeforeRestart = app.windows().length;
    expect(tabCountBeforeRestart).toBeGreaterThanOrEqual(3);

    // Explicitly select the *middle* tab via the native addon seam (see
    // tab-switch-shortcut.spec.ts) — not whichever tab macOS selects by
    // default when tabs are created — so that restoring the wrong tab (or no
    // tab at all) is distinguishable from restoring the right one.
    const selectedIndexBeforeRestart = await app.evaluate(({ BrowserWindow }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const addon = (globalThis as any).__notecoveMacTabs;
      if (!addon) return -1;
      const anchor = BrowserWindow.getAllWindows().find(
        (w) => addon.getTabCount(w.getNativeWindowHandle()) > 1
      );
      if (!anchor) return -1;
      const handle = anchor.getNativeWindowHandle();
      addon.selectTabAtIndex(handle, 1);
      return addon.getSelectedTabIndex(handle);
    });
    expect(selectedIndexBeforeRestart).toBe(1);

    // Quit and relaunch with the same userDataDir
    try {
      await Promise.race([
        app.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
      ]);
    } catch {
      // ignore close errors
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    clearMacOSSavedState();

    // Relaunch with the same saved state.
    const restarted = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${userDataDir}`],
      env: { ...process.env, NODE_ENV: 'test', E2E_HEADLESS: '1', INSTANCE_ID: 'tabs-persistence' },
      timeout: 60000,
    });

    try {
      const restoredWindow = await restarted.firstWindow({ timeout: 60000 });
      await waitForAppReady(restoredWindow);

      // All tabs should be restored as separate windows...
      expect(restarted.windows().length).toBe(tabCountBeforeRestart);

      // ...and, more importantly, actually regrouped into one real macOS tab
      // group (not just separate ungrouped windows that happen to add up to
      // the same count), with the previously-selected tab re-selected.
      await expect
        .poll(
          () =>
            restarted.evaluate(({ BrowserWindow }) => {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const addon = (globalThis as any).__notecoveMacTabs;
              if (!addon) return { count: 0, selected: -1, noAddon: true };
              const anchor = BrowserWindow.getAllWindows().find(
                (w) => addon.getTabCount(w.getNativeWindowHandle()) > 1
              );
              if (!anchor) return { count: 0, selected: -1 };
              const handle = anchor.getNativeWindowHandle();
              return {
                count: addon.getTabCount(handle),
                selected: addon.getSelectedTabIndex(handle),
              };
            }),
          { timeout: 10000 }
        )
        .toMatchObject({ count: tabCountBeforeRestart, selected: 1 });
    } finally {
      await restarted.close().catch(() => {});
    }
  });

  test('project and minimal-layout tabs are restored as part of the native tab group after app restart (gh#88)', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window, userDataDir } = await launchInstance({
      storageDir,
      name: 'tabs-mixed-persistence',
      timeout: 60000,
    });
    await waitForAppReady(window);

    // Create a note and a project in the main window.
    const createButton = window.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(window);

    const sdId = await window.evaluate(async () => {
      const dirs = await (window as any).electronAPI.sd.list();
      return (dirs as any[])[0]?.id as string;
    });
    const project = await window.evaluate(
      async ({ sdId }) => {
        return (window as any).electronAPI.project.create({
          name: 'Tab Restart Project',
          slugPrefix: 'TRP',
          sdId,
        });
      },
      { sdId }
    );

    // Open the project window — it's tabbed onto the main window.
    let windowPromise = app.waitForEvent('window', { timeout: 10000 });
    await window.evaluate(
      async ({ projectId }) => {
        return (window as any).electronAPI.project.openWindow(projectId);
      },
      { projectId: (project as any).id }
    );
    await windowPromise;

    // Double-click the note to also open it as a minimal-layout tab.
    windowPromise = app.waitForEvent('window', { timeout: 10000 });
    const notesList = window.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('[data-testid="note-list-item"]').first();
    await firstNote.dblclick();
    await windowPromise;

    const tabCountBeforeRestart = app.windows().length;
    expect(tabCountBeforeRestart).toBe(3);

    // Quit and relaunch with the same userDataDir.
    try {
      await Promise.race([
        app.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
      ]);
    } catch {
      // ignore close errors
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    clearMacOSSavedState();

    const restarted = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${userDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        INSTANCE_ID: 'tabs-mixed-persistence',
      },
      timeout: 60000,
    });

    try {
      const restoredWindow = await restarted.firstWindow({ timeout: 60000 });
      await waitForAppReady(restoredWindow);

      expect(restarted.windows().length).toBe(tabCountBeforeRestart);

      // All 3 windows (main, project, minimal) must come back in ONE real native
      // tab group, not as 3 separate standalone windows (gh#88).
      await expect
        .poll(
          () =>
            restarted.evaluate(({ BrowserWindow }) => {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const addon = (globalThis as any).__notecoveMacTabs;
              if (!addon) return -1;
              const anchor = BrowserWindow.getAllWindows().find(
                (w) => addon.getTabCount(w.getNativeWindowHandle()) > 1
              );
              return anchor ? addon.getTabCount(anchor.getNativeWindowHandle()) : -1;
            }),
          { timeout: 10000 }
        )
        .toBe(tabCountBeforeRestart);
    } finally {
      await restarted.close().catch(() => {});
    }
  });

  test('opening a project window creates a new tab', async ({ launchInstance, storageDir }) => {
    const { app, window } = await launchInstance({
      storageDir,
      name: 'tabs-project',
      timeout: 60000,
    });
    await waitForAppReady(window);

    // Create a project via IPC
    const sdId = await window.evaluate(async () => {
      const dirs = await (window as any).electronAPI.sd.list();
      return (dirs as any[])[0]?.id as string;
    });
    const project = await window.evaluate(
      async ({ sdId }) => {
        return (window as any).electronAPI.project.create({
          name: 'Tab Test Project',
          slugPrefix: 'TTP',
          sdId,
        });
      },
      { sdId }
    );

    const initialWindowCount = app.windows().length;
    const anchorBw = await app.browserWindow(window);
    const boundsBefore = await anchorBw.evaluate((w) => w.getBounds());
    const windowPromise = app.waitForEvent('window', { timeout: 10000 });

    // Open the project window — fails (RED) until tabbingIdentifier is added
    await window.evaluate(
      async ({ projectId }) => {
        return (window as any).electronAPI.project.openWindow(projectId);
      },
      { projectId: (project as any).id }
    );

    await windowPromise;

    expect(app.windows().length).toBe(initialWindowCount + 1);

    // gh#90: opening a new tab must not zoom/maximize the anchor window.
    expect(await anchorBw.evaluate((w) => w.isMaximized())).toBe(false);
    expect(await anchorBw.evaluate((w) => w.getBounds())).toEqual(boundsBefore);
  });

  test("a new tab does not re-show the What's New changelog", async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      name: 'tabs-whats-new',
      timeout: 60000,
    });
    await waitForAppReady(window);

    // Pretend the user last saw a very old version, so the What's New dialog
    // has un-seen changelog entries to show, then reload so the same window
    // re-claims the session slot and the dialog actually appears.
    await window.evaluate(() => (window as any).electronAPI.config.markVersionSeen('0.3.7'));
    // See RELOAD_SETTLE_MS doc comment: reloading too soon after launch can crash the renderer.
    await window.waitForTimeout(RELOAD_SETTLE_MS);
    await window.reload();
    await waitForAppReady(window);

    const whatsNew = window.getByRole('dialog', { name: /what's new/i });
    await expect(whatsNew).toBeVisible({ timeout: 10000 });

    // Open a new tab (native new-tab → app-level 'new-window-for-tab').
    const windowPromise = app.waitForEvent('window', { timeout: 10000 });
    await app.evaluate(({ app: electronApp }) => {
      electronApp.emit('new-window-for-tab');
    });
    const newTab = await windowPromise;
    await waitForAppReady(newTab);

    // The session claim belongs to the first window, so the new tab is denied
    // and must NOT show the changelog.
    const claimed = await newTab.evaluate(() =>
      (window as any).electronAPI.app.claimStartupWhatsNew()
    );
    expect(claimed).toBe(false);
    await expect(newTab.getByRole('dialog', { name: /what's new/i })).toHaveCount(0);
  });
});
