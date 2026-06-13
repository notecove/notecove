/**
 * E2E test for absolute tab selection (Cmd+1…Cmd+9), validating the
 * `@notecove/mac-tabs` native addon against a real Electron tab group.
 *
 * NoteCove uses macOS native tabs (each tab is a separate BrowserWindow). The
 * addon selects a tab by absolute index via `NSWindow.tabbedWindows` /
 * `NSWindowTabGroup`. This test builds a real 3-tab group and asserts the addon
 * reports the right tab count and actually selects the requested tab.
 *
 * Why drive the addon directly rather than the Cmd+# menu items: under
 * Playwright the app is not the frontmost OS application, so there is no
 * focused/key window — `BrowserWindow.getFocusedWindow()` is null, which the
 * menu → `switchToTabPosition` path depends on. That wiring is covered by unit
 * tests (menu.test.ts, tab-switcher.test.ts). Here we prove the native selection
 * logic end-to-end in a way that does not depend on OS focus, using a
 * NODE_ENV=test seam (`globalThis.__notecoveMacTabs`) that exposes the loaded
 * addon. Index round-trips (select i → selected === i) prove selection actually
 * took effect on a real tab group.
 */

import { test, expect } from './fixtures';
import { waitForAppReady } from './utils/e2e-wait-helpers';

test.describe('Tab switching (native addon, real tab group)', () => {
  test.skip(process.platform !== 'darwin', 'Native tabs are macOS-only');

  test('addon reports tab count and selects tab by index (incl. Cmd+9 = last)', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      name: 'tab-switch-shortcut',
      timeout: 60000,
    });
    await waitForAppReady(window);

    // Build a real tab group: newTab() tabs a new window onto the *sender*
    // window (this page), so we get one group of 3 regardless of OS focus.
    for (let i = 0; i < 2; i++) {
      const created = app.waitForEvent('window', { timeout: 10000 });
      await window.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (window as any).electronAPI.window.newTab();
      });
      await created;
    }

    // Drive the native addon directly against the tab group's anchor window.
    // `select(idx)` selects the tab at idx (or just reads, for idx < 0) and
    // returns the reported tab count and the addon's view of the selected index.
    const select = (idx: number) =>
      app.evaluate(({ BrowserWindow }, index) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const addon = (globalThis as any).__notecoveMacTabs;
        if (!addon) return { count: 0, selected: -1, ok: false, noAddon: true };
        const anchor = BrowserWindow.getAllWindows().find(
          (w) => addon.getTabCount(w.getNativeWindowHandle()) > 1
        );
        if (!anchor) return { count: 0, selected: -1, ok: false };
        const handle = anchor.getNativeWindowHandle();
        const ok = index >= 0 ? addon.selectTabAtIndex(handle, index) : true;
        return {
          count: addon.getTabCount(handle),
          selected: addon.getSelectedTabIndex(handle),
          ok,
        };
      }, idx);

    // The group should contain exactly 3 tabs.
    await expect.poll(async () => (await select(-1)).count, { timeout: 10000 }).toBe(3);

    // Cmd+1 → first tab (index 0)
    expect(await select(0)).toMatchObject({ ok: true, selected: 0 });

    // Cmd+2 → second tab (index 1)
    expect(await select(1)).toMatchObject({ ok: true, selected: 1 });

    // Cmd+9 → last tab: switchToTabPosition maps 9 to count-1 (= 2 here).
    expect(await select(2)).toMatchObject({ ok: true, selected: 2 });

    // Out-of-range index is a no-op: returns false and leaves selection at 2.
    expect(await select(5)).toMatchObject({ ok: false, selected: 2 });
  });
});
