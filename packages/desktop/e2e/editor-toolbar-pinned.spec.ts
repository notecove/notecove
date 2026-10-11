/**
 * E2E Test: Note editor toolbar stays pinned
 *
 * Bug (GitHub #32): the formatting toolbar scrolls inside the note editor, so
 * its first row of icons is hidden. Only `editor-scroll-container` may scroll;
 * no ancestor of the toolbar may have a non-zero scrollTop, and the toolbar
 * must stay fully on screen.
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

interface ToolbarState {
  toolbarTop: number;
  paneTop: number;
  scrolledAncestors: string[];
}

test.describe('Editor toolbar - pinned', () => {
  test('toolbar does not scroll when the editor content scrolls', async ({ page }) => {
    await waitForEditorReady(page);

    await page.getByTitle('Create note').click();
    await waitForEditorReady(page);

    await page.locator('.ProseMirror').click();
    for (let i = 1; i <= 80; i++) {
      await page.keyboard.type(`Line ${i}`);
      await page.keyboard.press('Enter');
    }
    // Caret is now at the bottom; ProseMirror has called scrollIntoView.

    const readState = (): Promise<ToolbarState> =>
      page.evaluate(() => {
        const toolbar = document.querySelector('[role="toolbar"][aria-label="Formatting"]');
        const scroller = document.querySelector('[data-testid="editor-scroll-container"]');
        if (!toolbar || !scroller) throw new Error('toolbar or scroll container missing');
        const scrolledAncestors: string[] = [];
        for (let el = toolbar.parentElement; el; el = el.parentElement) {
          if (el.scrollTop !== 0) {
            scrolledAncestors.push(
              `${el.tagName}[overflowY=${getComputedStyle(el).overflowY} client=${el.clientHeight} scroll=${el.scrollHeight} firstChild=${el.firstElementChild?.getAttribute('role') ?? el.firstElementChild?.tagName}]=${el.scrollTop}`
            );
          }
        }
        return {
          toolbarTop: toolbar.getBoundingClientRect().top,
          paneTop: toolbar.parentElement?.getBoundingClientRect().top ?? 0,
          scrolledAncestors,
        };
      });

    const atBottom = await readState();
    console.log('[toolbar-pinned] after typing:', JSON.stringify(atBottom));
    expect(atBottom.scrolledAncestors).toEqual([]);
    expect(atBottom.toolbarTop).toBeGreaterThanOrEqual(atBottom.paneTop);

    // Wheel-scroll over the content, including past the end (overscroll).
    await page.locator('[data-testid="editor-scroll-container"]').hover();
    await page.mouse.wheel(0, 100000);
    await page.mouse.wheel(0, -100000);
    await page.mouse.wheel(0, 100000);

    const afterWheel = await readState();
    console.log('[toolbar-pinned] after wheel:', JSON.stringify(afterWheel));
    expect(afterWheel.scrolledAncestors).toEqual([]);
    expect(afterWheel.toolbarTop).toBe(atBottom.toolbarTop);
  });
});
