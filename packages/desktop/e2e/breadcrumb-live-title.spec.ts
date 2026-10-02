/**
 * E2E: the breadcrumb (and window title) title updates live while editing,
 * and is not clobbered by unrelated note events such as pin toggles.
 *
 * Regression for GitHub issue #23 ("title in breadcrumb doesn't update live").
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe('Breadcrumb live title', () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page, { timeout: 15000 });
  });

  const typeTitle = async (page: import('@playwright/test').Page, title: string) => {
    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await editor.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(title);
  };

  test('updates the breadcrumb and window title as the first line is typed', async ({ page }) => {
    await typeTitle(page, 'Live Title One');

    const breadcrumb = page.locator('[data-testid="note-breadcrumb"]');
    await expect(breadcrumb).toContainText('Live Title One', { timeout: 10000 });
    await expect.poll(() => page.title(), { timeout: 10000 }).toContain('Live Title One');

    // Edit again: the breadcrumb must follow subsequent edits too
    await typeTitle(page, 'Live Title Two');
    await expect(breadcrumb).toContainText('Live Title Two', { timeout: 10000 });
    await expect(breadcrumb).not.toContainText('Live Title One');
  });

  test('keeps the title when the note is pinned and unpinned', async ({ page }) => {
    await typeTitle(page, 'Pin Survivor');

    const breadcrumb = page.locator('[data-testid="note-breadcrumb"]');
    await expect(breadcrumb).toContainText('Pin Survivor', { timeout: 10000 });

    await breadcrumb.getByRole('button', { name: 'Pin note' }).click();
    await expect(breadcrumb.getByRole('button', { name: 'Unpin note' })).toBeVisible({
      timeout: 10000,
    });
    await expect(breadcrumb).toContainText('Pin Survivor');
    await expect(breadcrumb).not.toContainText('Untitled');

    await breadcrumb.getByRole('button', { name: 'Unpin note' }).click();
    await expect(breadcrumb.getByRole('button', { name: 'Pin note' })).toBeVisible({
      timeout: 10000,
    });
    await expect(breadcrumb).toContainText('Pin Survivor');
    expect(await page.title()).toContain('Pin Survivor');
  });
});
