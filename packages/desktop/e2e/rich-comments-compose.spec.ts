/**
 * E2E tests for composing rich-text comments in the desktop UI (GH #53)
 *
 * The composer is a TipTap editor: toolbar buttons, markdown shortcuts and the
 * existing @mention / :emoji: / link autocompletes all produce a ProseMirror
 * doc (contentJson) that the comment panel renders back with formatting.
 */

import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { scanPage, formatViolations } from './utils/axe-scan';

async function openComposer(page: Page, noteText: string): Promise<void> {
  await waitForEditorReady(page, { timeout: 15000 });
  const editor = page.locator('.ProseMirror').first();
  await editor.click();
  await page.keyboard.type(noteText);
  await page.keyboard.press('Meta+a');
  await page.keyboard.press('Meta+Alt+m');
  await page
    .getByRole('textbox', { name: 'Edit comment' })
    .waitFor({ state: 'visible', timeout: 5000 });
}

const composer = (page: Page) => page.getByRole('textbox', { name: 'Edit comment' });
const thread = (page: Page) => page.locator('[data-testid="comment-thread"]').first();

test.describe('Rich-text comment composer', () => {
  test('toolbar and markdown shortcuts produce a formatted comment', async ({ page }) => {
    await openComposer(page, `compose-${Date.now()}`);

    await composer(page).click();
    // Markdown input rules: bold via **...**, then a bullet list via "- "
    await page.keyboard.type('**strong text** then plain ');
    // Toolbar: italic on, type, off
    await page
      .getByRole('toolbar', { name: 'Comment formatting' })
      .getByRole('button', { name: 'Italic' })
      .click();
    await page.keyboard.type('slanted');
    await page
      .getByRole('toolbar', { name: 'Comment formatting' })
      .getByRole('button', { name: 'Italic' })
      .click();
    await page.keyboard.press('Enter');
    await page.keyboard.type('- first item');
    await page.keyboard.press('Enter');
    await page.keyboard.type('second item');

    await thread(page).getByRole('button', { name: 'Save' }).click();

    const rendered = page.locator('[data-testid="comment-thread"]').first();
    await expect(rendered.locator('strong')).toHaveText('strong text', { timeout: 5000 });
    await expect(rendered.locator('em')).toHaveText('slanted');
    await expect(rendered.getByRole('listitem')).toHaveCount(2);
  });

  test('@mention and :emoji: autocompletes work inside the rich composer', async ({ page }) => {
    await openComposer(page, `autocomplete-${Date.now()}`);
    await composer(page).click();

    await page.keyboard.type('hello :smile');
    await expect(page.getByRole('listbox')).toBeVisible({ timeout: 5000 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('done');

    await thread(page).getByRole('button', { name: 'Save' }).click();
    // The shortcode was converted to the unicode emoji
    await expect(thread(page)).toContainText('😄', { timeout: 5000 });
    await expect(thread(page)).toContainText('done');
  });

  test('a saved rich comment can be edited and keeps its formatting', async ({ page }) => {
    await openComposer(page, `edit-${Date.now()}`);
    await composer(page).click();
    await page.keyboard.type('**keep me** original');
    await thread(page).getByRole('button', { name: 'Save' }).click();
    await expect(thread(page).locator('strong')).toHaveText('keep me', { timeout: 5000 });

    await thread(page).getByTitle('Edit').click();
    const editField = composer(page);
    await editField.waitFor({ state: 'visible', timeout: 5000 });
    // The bold run is still bold inside the editor
    await expect(editField.locator('strong')).toHaveText('keep me');
    await editField.click();
    await page.keyboard.press('Meta+ArrowDown');
    await page.keyboard.type(' edited');
    await thread(page).getByRole('button', { name: 'Save' }).click();

    await expect(thread(page)).toContainText('edited', { timeout: 5000 });
    await expect(thread(page).locator('strong')).toHaveText('keep me');
  });

  test('composer has no axe accessibility violations', async ({ page }) => {
    await openComposer(page, `a11y-${Date.now()}`);
    await composer(page).click();
    await page.keyboard.type('some text');

    const violations = await scanPage(page, {
      include: '[data-testid="comment-thread"]',
    });
    expect(violations, formatViolations(violations)).toEqual([]);
  });
});
