/**
 * E2E tests for NoteCove Desktop App
 *
 * These tests launch the actual Electron application and test it end-to-end
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe('NoteCove Desktop App', () => {
  test('should launch and display the main window', async ({ page }) => {
    // Wait for app to be ready
    await page.waitForSelector('body', { timeout: 10000 });
    // Verify window is visible
    expect(await page.isVisible('body')).toBe(true);
  });

  test('should display the folder panel', async ({ page }) => {
    // Wait for folder panel content to load
    await page.waitForSelector('text=Folders', { timeout: 10000 });

    // Check for folder panel title
    const title = await page.locator('text=Folders').first();
    await expect(title).toBeVisible();
  });

  test('should display the notes list panel', async ({ page }) => {
    // Check for notes panel title
    const title = await page.locator('text=Notes').first();
    await expect(title).toBeVisible();
  });

  test('should display the editor panel', async ({ page }) => {
    // Wait for React to render and TipTap to initialize
    await waitForEditorReady(page, { timeout: 10000 });

    // Check for TipTap editor (look for ProseMirror container)
    const editor = await page.locator('.ProseMirror').first();
    await expect(editor).toBeVisible();
  });

  test('should have Material-UI theme applied', async ({ page }) => {
    // Check that MUI components are rendered
    const body = await page.locator('body');
    await expect(body).toBeVisible();

    // Verify some MUI styling is applied (CssBaseline removes margins)
    const bodyMargin = await body.evaluate((el) => {
      return window.getComputedStyle(el).margin;
    });
    expect(bodyMargin).toBe('0px');
  });

  test('should have window title set', async ({ page }) => {
    const title = await page.title();
    expect(title).toBeTruthy();
  });

  test('window should have correct dimensions', async ({ page: _page, electronApp }) => {
    // For Electron apps, we need to check the window bounds instead of viewport
    const bounds = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      return win?.getBounds();
    });

    expect(bounds).toBeTruthy();
    if (bounds) {
      // Default window size from main/index.ts is 1200x800
      expect(bounds.width).toBe(1200);
      expect(bounds.height).toBe(800);
    }
  });
});
