/**
 * E2E tests for the Cmd+Shift+B backlinks panel keyboard shortcut.
 *
 * Tests:
 * 1. The "View Backlinks" menu item has the CmdOrCtrl+Shift+B accelerator configured.
 * 2. Pressing Cmd+Shift+Q in the editor applies Blockquote formatting (regression guard
 *    for the shortcut reassignment from Cmd+Shift+B to Cmd+Shift+Q).
 */

import { test, expect } from './fixtures';
import { waitForAppReady, waitForEditorReady, KEYBOARD_SETTLE } from './utils/e2e-wait-helpers';

test.describe('Backlinks keyboard shortcut (Cmd+Shift+B)', () => {
  test.beforeEach(async ({ page }) => {
    await waitForAppReady(page);
  });

  test('View Backlinks menu item has CmdOrCtrl+Shift+B accelerator', async ({ electronApp }) => {
    const accelerator = await electronApp.evaluate(({ Menu }) => {
      const menu = Menu.getApplicationMenu();
      if (!menu) return null;

      const viewMenu = menu.items.find((item) => item.label === 'View');
      if (!viewMenu?.submenu) return null;

      const viewBacklinks = viewMenu.submenu.items.find((item) => item.label === 'View Backlinks');
      return viewBacklinks?.accelerator ?? null;
    });

    expect(accelerator).toBe('CmdOrCtrl+Shift+B');
  });

  test('Cmd+Shift+Q applies Blockquote formatting in the editor', async ({ page }) => {
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await editor.click();

    // Type some text
    await page.keyboard.type('Test blockquote line');

    // Press Cmd+Shift+Q (the new Blockquote shortcut)
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+q' : 'Control+Shift+q');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // The line should now be inside a <blockquote> element
    const blockquote = editor.locator('blockquote');
    await expect(blockquote).toBeVisible({ timeout: 3000 });
  });
});
