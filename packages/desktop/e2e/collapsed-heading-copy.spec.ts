/**
 * E2E tests for copying/cutting a collapsed heading.
 *
 * When a heading is collapsed, its content is hidden but still in the document.
 * Copying or cutting the heading should include that hidden content, and a
 * pasted heading should appear expanded (content visible).
 *
 * Tests run serially because they share the system clipboard.
 */

import { test, expect } from './fixtures';
import { KEYBOARD_SETTLE, CLIPBOARD_SETTLE } from './utils/e2e-wait-helpers';

test.describe.configure({ mode: 'serial' });

const EDITOR = '.ProseMirror[contenteditable="true"]';

async function newClearedEditor(page: import('@playwright/test').Page) {
  await page.click('button[title="Create note"]');
  const editor = page.locator(EDITOR);
  await expect(editor).toBeVisible({ timeout: 5000 });
  await editor.click();
  // Clear any existing content.
  await editor.click({ clickCount: 3 });
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(KEYBOARD_SETTLE);
  return editor;
}

async function typeCollapsedHeadingWithBody(page: import('@playwright/test').Page) {
  // Markdown input rule: "# " starts an H1.
  await page.keyboard.type('# My Heading');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(KEYBOARD_SETTLE);
  await page.keyboard.type('Hidden body');
  await page.waitForTimeout(KEYBOARD_SETTLE);

  // Put the cursor back in the heading and collapse it (Mod-.)
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(KEYBOARD_SETTLE);
  await page.keyboard.press('Meta+Period');
  await page.waitForTimeout(KEYBOARD_SETTLE);
}

test.describe('Collapsed heading copy/cut', () => {
  test('copying a collapsed heading includes the hidden content and pastes expanded', async ({
    page,
    electronApp,
  }) => {
    const editor = await newClearedEditor(page);
    await typeCollapsedHeadingWithBody(page);

    // The body should now be hidden under the collapsed heading.
    await expect(editor.locator('p', { hasText: 'Hidden body' })).toBeHidden();

    // Select only the heading line and copy.
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Meta+c');
    await page.waitForTimeout(CLIPBOARD_SETTLE);

    const clipboardText = await electronApp.evaluate(async ({ clipboard }) => clipboard.readText());
    expect(clipboardText).toBe('My Heading\n\nHidden body');

    // Paste into a fresh note: the heading should be expanded (content visible).
    const editor2 = await newClearedEditor(page);
    await page.keyboard.press('Meta+v');
    await page.waitForTimeout(CLIPBOARD_SETTLE);

    await expect(editor2.locator('h1', { hasText: 'My Heading' })).toBeVisible();
    await expect(editor2.locator('p', { hasText: 'Hidden body' })).toBeVisible();
    await expect(editor2.locator('h1[data-collapsed="true"]')).toHaveCount(0);
  });

  test('cutting a collapsed heading (no selection) removes and copies the whole subtree', async ({
    page,
    electronApp,
  }) => {
    const editor = await newClearedEditor(page);
    // Build heading + body + a trailing heading (terminates the subtree) BEFORE
    // collapsing, so we can confirm only the collapsed subtree is removed.
    await page.keyboard.type('# My Heading');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.type('Hidden body');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.type('# Keep Me');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Move the cursor up into the first heading and collapse it.
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Meta+Period');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await expect(editor.locator('p', { hasText: 'Hidden body' })).toBeHidden();

    // Cursor is on the collapsed heading with no selection — cut the subtree.
    await page.keyboard.press('Meta+x');
    await page.waitForTimeout(CLIPBOARD_SETTLE);

    const clipboardText = await electronApp.evaluate(async ({ clipboard }) => clipboard.readText());
    expect(clipboardText).toBe('My Heading\n\nHidden body');

    // The collapsed subtree is gone; the trailing heading remains.
    await expect(editor.locator('h1', { hasText: 'My Heading' })).toHaveCount(0);
    await expect(editor.locator('p', { hasText: 'Hidden body' })).toHaveCount(0);
    await expect(editor.locator('h1', { hasText: 'Keep Me' })).toBeVisible();
  });
});
