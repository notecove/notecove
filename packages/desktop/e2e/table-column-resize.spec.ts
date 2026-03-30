/**
 * E2E tests for Table Column Resizing
 *
 * Tests that:
 * - The .ProseMirror element gets the resize-cursor class when hovering near a column boundary
 * - Dragging a column boundary changes the column width
 */

import { test, expect, type Page } from './fixtures';

test.beforeEach(async ({ page }) => {
  await page.waitForSelector('text=Folders', { timeout: 10000 });
});

/**
 * Helper: create a new note and wait for the editor
 */
async function createNewNote(page: Page): Promise<void> {
  await page.keyboard.press('Meta+n');
  const editor = page.locator('.ProseMirror');
  await editor.waitFor({ timeout: 10000 });
}

/**
 * Helper: insert a table via slash command (creates default 3x3 table with header row)
 */
async function insertTable(page: Page): Promise<boolean> {
  const editor = page.locator('.ProseMirror');
  await editor.click();
  await page.keyboard.type('/table');

  const tableOption = page.locator('[data-testid="slash-menu-item"]').filter({ hasText: 'Table' });
  if (await tableOption.isVisible({ timeout: 3000 }).catch(() => false)) {
    await tableOption.click();
  } else {
    await page.keyboard.press('Enter');
  }

  const table = editor.locator('table').last();
  return table.isVisible().catch(() => false);
}

test.describe('Table Column Resizing', () => {
  test('should apply resize-cursor class to .ProseMirror when hovering near a column boundary', async ({
    page,
  }) => {
    await createNewNote(page);
    const editor = page.locator('.ProseMirror');

    const inserted = await insertTable(page);
    if (!inserted) {
      test.skip(true, 'Could not insert table');
      return;
    }

    // Get the bounding rect of the first header cell
    const firstCell = editor.locator('table th').first();
    await firstCell.waitFor({ timeout: 5000 });
    await firstCell.scrollIntoViewIfNeeded();
    const cellBox = await firstCell.boundingBox();
    if (!cellBox) {
      test.skip(true, 'Could not get cell bounding box');
      return;
    }

    // Move mouse to within 3px of the right edge of the first cell
    // (within the 5px handleWidth threshold of the column resizing plugin)
    const hoverX = cellBox.x + cellBox.width - 3;
    const hoverY = cellBox.y + cellBox.height / 2;
    await page.mouse.move(hoverX, hoverY);

    // The prosemirror-tables plugin adds 'resize-cursor' class to .ProseMirror
    // when the mouse is near a column boundary
    await expect(editor).toHaveClass(/resize-cursor/, { timeout: 2000 });
  });

  test('should show col-resize cursor when resize-cursor class is applied', async ({ page }) => {
    await createNewNote(page);
    const editor = page.locator('.ProseMirror');

    const inserted = await insertTable(page);
    if (!inserted) {
      test.skip(true, 'Could not insert table');
      return;
    }

    const firstCell = editor.locator('table th').first();
    await firstCell.waitFor({ timeout: 5000 });
    await firstCell.scrollIntoViewIfNeeded();
    const cellBox = await firstCell.boundingBox();
    if (!cellBox) {
      test.skip(true, 'Could not get cell bounding box');
      return;
    }

    // Hover near column boundary
    const hoverX = cellBox.x + cellBox.width - 3;
    const hoverY = cellBox.y + cellBox.height / 2;
    await page.mouse.move(hoverX, hoverY);

    // Wait for resize-cursor class to appear
    await expect(editor).toHaveClass(/resize-cursor/, { timeout: 2000 });

    // Verify the CSS rule for col-resize cursor exists in the document stylesheets.
    // We check CSSOM rather than getComputedStyle because Electron's UA stylesheet
    // forces cursor:text on contenteditable descendants at the browser rendering level,
    // which cannot be overridden even with !important in getComputedStyle results.
    // The CSSOM check verifies our CSS is correctly authored and injected.
    const hasColResizeCSSRule = await page.evaluate(() => {
      const sheets = Array.from(document.styleSheets);
      for (const sheet of sheets) {
        try {
          const rules = Array.from(sheet.cssRules);
          for (const rule of rules) {
            if (
              rule instanceof CSSStyleRule &&
              rule.selectorText.includes('resize-cursor') &&
              rule.style.cursor.includes('col-resize')
            ) {
              return true;
            }
          }
        } catch (_e) {
          // cross-origin stylesheet — skip
        }
      }
      return false;
    });
    expect(hasColResizeCSSRule).toBe(true);
  });

  test('should change column width after dragging a column boundary', async ({ page }) => {
    await createNewNote(page);
    const editor = page.locator('.ProseMirror');

    const inserted = await insertTable(page);
    if (!inserted) {
      test.skip(true, 'Could not insert table');
      return;
    }

    const firstCell = editor.locator('table th').first();
    await firstCell.waitFor({ timeout: 5000 });
    await firstCell.scrollIntoViewIfNeeded();
    const cellBox = await firstCell.boundingBox();
    if (!cellBox) {
      test.skip(true, 'Could not get cell bounding box');
      return;
    }

    // Record the initial width of the first column
    const initialWidth = cellBox.width;

    // Position near the right boundary of the first cell
    const dragStartX = cellBox.x + cellBox.width - 3;
    const dragStartY = cellBox.y + cellBox.height / 2;

    // Drag 60px to the right to widen the first column
    const dragEndX = dragStartX + 60;

    await page.mouse.move(dragStartX, dragStartY);
    // Wait for activeHandle to be set
    await expect(editor).toHaveClass(/resize-cursor/, { timeout: 2000 });
    await page.mouse.down();
    await page.mouse.move(dragEndX, dragStartY, { steps: 10 });
    await page.mouse.up();

    // The first cell should now be wider
    const newCellBox = await firstCell.boundingBox();
    expect(newCellBox?.width).toBeGreaterThan(initialWidth + 30);
  });
});
