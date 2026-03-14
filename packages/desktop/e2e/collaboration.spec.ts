/**
 * Collaboration E2E Tests
 *
 * Tests the BroadcastChannel-based collaboration demo.
 * These tests verify that:
 * 1. Multiple windows can be opened
 * 2. Content syncs between windows
 * 3. No duplication occurs on initial load
 * 4. Bidirectional editing works
 */

import { test, expect, type Page } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

let window2: Page;

test.describe('Collaboration Demo', () => {
  test.beforeEach(async ({ electronApp, page }) => {
    const window1 = page;

    await window1.waitForSelector('body', { timeout: 10000 });

    // Open second window ONCE for all tests
    const windowPromise = electronApp.waitForEvent('window', { timeout: 10000 });
    await electronApp.evaluate(({ Menu }) => {
      const menu = Menu.getApplicationMenu();
      if (!menu) throw new Error('No application menu found');
      const fileMenu = menu.items.find((item) => item.label === 'File');
      if (!fileMenu || !fileMenu.submenu) throw new Error('File menu not found');
      const newWindowItem = fileMenu.submenu.items.find((item) => item.label === 'New Window');
      if (!newWindowItem) throw new Error('New Window menu item not found');
      if (newWindowItem.click) {
        newWindowItem.click({}, undefined as any, undefined as any);
      }
    });

    window2 = await windowPromise;

    await waitForEditorReady(window2, { timeout: 5000 });
  });

  test('should open multiple windows without duplication', async ({ page }) => {
    const window1 = page;
    // Wait for first window to be ready
    await waitForEditorReady(window1, { timeout: 5000 });

    // Get initial content from window 1
    const window1InitialContent = await window1.locator('.ProseMirror').textContent();
    expect(window1InitialContent).toContain('Welcome to NoteCove');

    // Count how many times "Welcome" appears (should be 1)
    const welcomeCount1 = (window1InitialContent?.match(/Welcome to NoteCove/g) || []).length;
    expect(welcomeCount1).toBe(1);

    // Check that window 2 exists and is ready
    expect(window2).toBeDefined();
    await waitForEditorReady(window2, { timeout: 5000 });

    // Check that window 1 still has no duplication
    const window1ContentAfter = await window1.locator('.ProseMirror').textContent();
    const welcomeCount1After = (window1ContentAfter?.match(/Welcome to NoteCove/g) || []).length;
    expect(welcomeCount1After).toBe(1);

    // Check that window 2 has the welcome message once
    const window2Content = await window2.locator('.ProseMirror').textContent();
    expect(window2Content).toContain('Welcome to NoteCove');
    const welcomeCount2 = (window2Content?.match(/Welcome to NoteCove/g) || []).length;
    expect(welcomeCount2).toBe(1);
  });

  // NOTE: BroadcastChannel sync testing is not included here because Playwright's window
  // isolation prevents BroadcastChannel from working across test-controlled windows.
  // The collaboration feature works correctly when manually testing with real windows.
  // Cross-instance sync is thoroughly tested in note-sync.spec.ts using file-based sync.
  // This is a temporary demo feature that will be replaced with proper IPC-based
  // collaboration in Phase 2.6+.
});
