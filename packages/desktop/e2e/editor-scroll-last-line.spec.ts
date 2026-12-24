/**
 * E2E Test: Editor scroll behavior for long last lines
 *
 * Bug: When the last line of a note is longer than the editor width,
 * you can't scroll to see the wrapped portion with the mouse wheel.
 * You have to use keyboard arrow-down.
 *
 * @see NOTE-g1y
 */

import { test, expect } from './fixtures';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

test.describe('Editor scroll - long last line', () => {
  test('wrapped last line should be scrollable into view', async ({ page }) => {
    // Wait for app and editor to be ready
    await waitForEditorReady(page);

    // Create a new note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Fill the editor with enough lines to push content near the bottom,
    // then add a very long last line that will wrap multiple times
    for (let i = 1; i <= 30; i++) {
      await page.keyboard.type(`Line ${i}`);
      await page.keyboard.press('Enter');
    }

    // Type a very long last line (will wrap many times in a 750px-wide editor)
    const longLine = 'SCROLLTEST ' + 'abcdefghij '.repeat(200) + 'END_MARKER';
    await page.keyboard.type(longLine);

    // Wait for content to render
    await page.waitForTimeout(500);

    // The scroll container should allow scrolling past the content
    // so that the wrapped last line is fully visible
    const scrollInfo = await page.evaluate(() => {
      const container = document.querySelector('[data-testid="editor-scroll-container"]');
      if (!container) return { scrollHeight: 0, clientHeight: 0 };
      return {
        scrollHeight: container.scrollHeight,
        clientHeight: container.clientHeight,
      };
    });

    console.log(
      `[scroll-last-line] scrollHeight: ${scrollInfo.scrollHeight}, clientHeight: ${scrollInfo.clientHeight}`
    );

    // The editor should have enough scrollable space that the content
    // extends well beyond the visible area (paddingBottom provides this)
    // Without paddingBottom on .ProseMirror, scrollHeight barely exceeds clientHeight
    // With paddingBottom, scrollHeight should be significantly larger
    expect(scrollInfo.scrollHeight).toBeGreaterThan(scrollInfo.clientHeight + 100);

    // Verify we can scroll to the bottom and the content is accessible
    const canScrollToEnd = await page.evaluate(() => {
      const container = document.querySelector('[data-testid="editor-scroll-container"]');
      if (!container) return false;
      // Scroll to the very bottom
      container.scrollTop = container.scrollHeight;
      // Check that we actually scrolled
      return container.scrollTop > 0;
    });

    expect(canScrollToEnd).toBe(true);
  });
});
