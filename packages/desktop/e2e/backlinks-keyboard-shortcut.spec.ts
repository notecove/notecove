/**
 * E2E tests for the Cmd+Shift+B backlinks panel keyboard shortcut.
 *
 * Tests:
 * 1. The "View Backlinks" menu item has the CmdOrCtrl+Shift+B accelerator configured.
 * 2. Pressing Cmd+Shift+Q in the editor applies Blockquote formatting (regression guard
 *    for the shortcut reassignment from Cmd+Shift+B to Cmd+Shift+Q).
 * 3. GH #72 regression: clicking the real "View Backlinks" menu item (the exact handler
 *    a Cmd+Shift+B accelerator press invokes) opens the panel in a single-note ("minimal")
 *    window end-to-end — main process safeBroadcast through to the renderer.
 *
 * Playwright cannot synthesize a real keypress that reaches Electron's native menu
 * accelerator system (it's handled by the OS/main process, not the renderer — see the
 * header comment in hotkey-audit.spec.ts for the same established limitation), so test 3
 * invokes the menu item's `click()` directly instead — the identical code path a real
 * accelerator triggers.
 *
 * This suite does NOT attempt to e2e-test the renderer's per-window `document.hasFocus()`
 * guard in isolation (i.e. that only the OS-focused window reacts when several are open).
 * This project's e2e windows are created with `show: false` and, per the GH #56
 * "no-focus-steal" policy (see no-focus-steal.spec.ts), are deliberately never given real
 * exclusive OS focus — `BrowserWindow.isFocused()` is false for every window throughout a
 * test run, and `document.hasFocus()` reports `true` in every window's renderer as a
 * result. There is no real OS focus signal here to differentiate against, so that guard is
 * covered at the unit level only (useMenuHandlers.test.ts, TipTapEditor.view-item-json.test.tsx,
 * ProjectWindow.test.tsx), where `document.hasFocus()` is mocked directly per-test.
 */

import { test, expect } from './fixtures';
import { waitForAppReady, waitForEditorReady, KEYBOARD_SETTLE } from './utils/e2e-wait-helpers';
import { getFirstSdId } from './cross-machine-sync-helpers';

test.describe('Backlinks keyboard shortcut (Cmd+Shift+B)', () => {
  test.beforeEach(async ({ page }) => {
    await waitForAppReady(page);
  });

  test('View Backlinks menu item has CmdOrCtrl+Shift+B accelerator', async ({ electronApp }) => {
    const accelerator = await electronApp.evaluate(({ Menu }) => {
      const menu = Menu.getApplicationMenu();
      if (!menu) return null;

      const toolsMenu = menu.items.find((item) => item.label === 'Tools');
      if (!toolsMenu?.submenu) return null;

      const viewBacklinks = toolsMenu.submenu.items.find((item) => item.label === 'View Backlinks');
      return viewBacklinks?.accelerator ?? null;
    });

    expect(accelerator).toBe('CmdOrCtrl+Shift+B');
  });

  test('Cmd+Shift+Q applies Blockquote formatting in the editor', async ({ page }) => {
    await waitForEditorReady(page);

    // Create a new empty note so we don't collide with sample/welcome content
    // (the seeded note contains its own blockquotes, which would break a bare
    // editor.locator('blockquote') with strict-mode-violation).
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+n' : 'Control+n');
    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await editor.waitFor({ timeout: 10000 });
    await editor.click();

    // Type a unique line so we can target our new blockquote precisely.
    const marker = `Test blockquote ${Date.now()}`;
    await page.keyboard.type(marker);

    // Press Cmd+Shift+Q (the new Blockquote shortcut)
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+q' : 'Control+Shift+q');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // The line should now be inside a <blockquote> element
    const blockquote = editor.locator('blockquote', { hasText: marker });
    await expect(blockquote).toBeVisible({ timeout: 3000 });
  });

  test('View Backlinks menu command opens the panel in a single-note window (GH #72)', async ({
    page,
    electronApp,
  }) => {
    await waitForEditorReady(page);

    // Open a note in its own minimal (single-note) window — the window class originally
    // affected by GH #72 (keyboard shortcut intermittently failed there).
    const sdId = await getFirstSdId(page);
    const noteId = await page.evaluate(
      async ({ sdId, title }) => window.electronAPI.note.create(sdId, null, title),
      { sdId, title: 'GH72 Minimal Window Note' }
    );

    const minimalWindowPromise = electronApp.waitForEvent('window', { timeout: 15000 });
    await page.evaluate((id) => window.electronAPI.window.openNoteInNewWindow(id), noteId);
    const minimalPage = await minimalWindowPromise;
    await minimalPage.waitForLoadState('domcontentloaded');
    await expect(minimalPage.locator('.ProseMirror')).toBeVisible({ timeout: 10000 });

    const minimalBacklinksHeader = minimalPage.getByText('Backlinks', { exact: true });
    await expect(minimalBacklinksHeader).not.toBeVisible();

    // Invoke the real "View Backlinks" menu item's click handler — the exact code path
    // a Cmd+Shift+B accelerator press triggers (menu.ts -> safeBroadcast -> this window's
    // renderer guard).
    await electronApp.evaluate(({ Menu }) => {
      const menu = Menu.getApplicationMenu();
      const toolsMenu = menu?.items.find((item) => item.label === 'Tools');
      const viewBacklinks = toolsMenu?.submenu?.items.find(
        (item) => item.label === 'View Backlinks'
      );
      viewBacklinks?.click();
    });

    await expect(minimalBacklinksHeader).toBeVisible({ timeout: 5000 });
  });
});
