/**
 * E2E tests: triple-click in a code block selects one logical line (terminal-style),
 * including when the line wraps. Double-click still selects a word.
 *
 * @see https://github.com/notecove/notecove/issues/37
 */

import { test, expect } from './fixtures';
import { waitForAppReady, waitForNoteCreated } from './utils/e2e-wait-helpers';
import type { Page } from 'playwright';

const LINES = [
  'cmd1 ' + 'alpha '.repeat(40).trim(),
  'cmd2 ' + 'bravo '.repeat(40).trim(),
  'cmd3 ' + 'charlie '.repeat(40).trim(),
];

/** Viewport coordinates of the character at `charOffset` within the code block text */
async function pointAtOffset(page: Page, charOffset: number): Promise<{ x: number; y: number }> {
  return page.evaluate((offset) => {
    const code = document.querySelector('.ProseMirror pre code');
    if (!code) throw new Error('no code block');
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    let remaining = offset;
    let node = walker.nextNode();
    while (node) {
      const len = node.textContent?.length ?? 0;
      if (remaining < len) {
        const range = document.createRange();
        range.setStart(node, remaining);
        range.setEnd(node, remaining + 1);
        const rect = range.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }
      remaining -= len;
      node = walker.nextNode();
    }
    throw new Error('offset out of range');
  }, charOffset);
}

test.describe('Code block triple-click line selection', () => {
  test.beforeEach(async ({ page }) => {
    await waitForAppReady(page);

    // Work in a fresh, empty note. Appending to the Welcome note raced its content loading:
    // Meta+End could land mid-document, so the typed lines ended up in the wrong place.
    await page.click('button[title="Create note"]');
    await waitForNoteCreated(page);

    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await editor.click();
    await page.keyboard.press('Shift+Meta+c');
    await expect(editor.locator('pre code').first()).toBeVisible({ timeout: 5000 });

    for (let i = 0; i < LINES.length; i++) {
      await page.keyboard.insertText(LINES[i] ?? '');
      if (i < LINES.length - 1) {
        await page.keyboard.press('Enter');
      }
    }
    await expect(editor.locator('pre code').first()).toContainText(LINES[2] ?? '');
  });

  test('triple-click selects only the clicked (wrapped) line', async ({ page }) => {
    // Click a character deep in line 2 (past the first visual row)
    const offset = (LINES[0]?.length ?? 0) + 1 + 150;
    const { x, y } = await pointAtOffset(page, offset);

    await page.mouse.click(x, y, { clickCount: 3 });

    await expect(async () => {
      const selected = await page.evaluate(() => window.getSelection()?.toString() ?? '');
      expect(selected.replace(/\n$/, '')).toBe(LINES[1]);
    }).toPass({ timeout: 5000 });
  });

  test('double-click still selects a single word', async ({ page }) => {
    const offset = (LINES[0]?.length ?? 0) + 1 + 2; // inside "cmd2"
    const { x, y } = await pointAtOffset(page, offset);

    await page.mouse.click(x, y, { clickCount: 2 });

    await expect(async () => {
      const selected = await page.evaluate(() => window.getSelection()?.toString() ?? '');
      expect(selected.trim()).toBe('cmd2');
    }).toPass({ timeout: 5000 });
  });
});
