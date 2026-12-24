/**
 * iOS Editor - Cursor Position API Tests
 *
 * Verify that NoteCoveEditor.getCursorPosition() and setCursorPosition(offset)
 * are exposed and behave correctly.
 */

import { test, expect, Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const testPagePath = 'file://' + path.resolve(__dirname, 'ios-editor-test.html');

async function getEditor(page: Page) {
  return page.locator('#editor .ProseMirror');
}

test.describe('iOS Editor - Cursor Position API', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(testPagePath);
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });
    // Enable editing so cursor operations work
    await page.evaluate(() => {
      (
        window as unknown as { NoteCoveEditor: { setEditable: (v: boolean) => void } }
      ).NoteCoveEditor.setEditable(true);
    });
  });

  test('getCursorPosition is exposed on NoteCoveEditor', async ({ page }) => {
    const exists = await page.evaluate(() => {
      const editor = (window as unknown as { NoteCoveEditor: Record<string, unknown> })
        .NoteCoveEditor;
      return typeof editor.getCursorPosition === 'function';
    });
    expect(exists).toBe(true);
  });

  test('setCursorPosition is exposed on NoteCoveEditor', async ({ page }) => {
    const exists = await page.evaluate(() => {
      const editor = (window as unknown as { NoteCoveEditor: Record<string, unknown> })
        .NoteCoveEditor;
      return typeof editor.setCursorPosition === 'function';
    });
    expect(exists).toBe(true);
  });

  test('getCursorPosition returns a number', async ({ page }) => {
    const editor = await getEditor(page);
    await editor.click();
    const pos = await page.evaluate(() => {
      return (
        window as unknown as { NoteCoveEditor: { getCursorPosition: () => number } }
      ).NoteCoveEditor.getCursorPosition();
    });
    expect(typeof pos).toBe('number');
    expect(pos).toBeGreaterThanOrEqual(0);
  });

  test('setCursorPosition moves the cursor', async ({ page }) => {
    const editor = await getEditor(page);
    await editor.click();
    await page.keyboard.type('Hello world');

    // Move cursor to position 5 (after "Hello")
    await page.evaluate(() => {
      (
        window as unknown as { NoteCoveEditor: { setCursorPosition: (n: number) => void } }
      ).NoteCoveEditor.setCursorPosition(5);
    });

    const pos = await page.evaluate(() => {
      return (
        window as unknown as { NoteCoveEditor: { getCursorPosition: () => number } }
      ).NoteCoveEditor.getCursorPosition();
    });
    expect(pos).toBe(5);
  });

  test('setCursorPosition clamps to document length', async ({ page }) => {
    const editor = await getEditor(page);
    await editor.click();
    await page.keyboard.type('Hi');

    // Set an absurdly large offset — should clamp to doc end
    await page.evaluate(() => {
      (
        window as unknown as { NoteCoveEditor: { setCursorPosition: (n: number) => void } }
      ).NoteCoveEditor.setCursorPosition(999999);
    });

    const pos = await page.evaluate(() => {
      return (
        window as unknown as { NoteCoveEditor: { getCursorPosition: () => number } }
      ).NoteCoveEditor.getCursorPosition();
    });
    // Position should be <= doc length (not 999999)
    expect(pos).toBeLessThan(100);
  });
});
