/**
 * E2E Tests for Unsaved Comment Guard
 *
 * 1. Blur-persist: comment input stays open when user has typed content
 * 2. Blur-dismiss: empty draft still auto-dismissed on click away (unchanged)
 *
 * Note: The window-close guard dialog (will-prevent-unload + native dialog)
 * cannot be tested E2E in test mode because the main-process handler skips
 * the dialog in test/headless mode to avoid blocking teardown.
 * That behavior must be verified manually.
 */

import { test, expect, type Page } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

const PANEL_SETTLE = 300;

// ── Helpers ───────────────────────────────────────────────────────────────────

async function fillEditor(page: Page, text: string): Promise<void> {
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  const editor = page.locator('.ProseMirror');
  await editor.click();
  await page.keyboard.press(`${modifier}+A`);
  await page.keyboard.type(text);
}

async function selectAllInEditor(page: Page): Promise<void> {
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  const editor = page.locator('.ProseMirror');
  await editor.click();
  await page.keyboard.press(`${modifier}+A`);
}

async function addCommentOnSelection(page: Page): Promise<void> {
  const addCommentBtn = page.locator('[data-testid="comment-button"]');
  await addCommentBtn.click();
  await expect(page.locator('[data-testid="comment-thread"]').first()).toBeVisible({
    timeout: 5000,
  });
}

/** Get the contenteditable input inside the first comment thread's edit box. */
function commentEditField(page: Page) {
  return page
    .locator('[data-testid="comment-thread"]')
    .first()
    .locator('[contenteditable="true"]');
}

async function countCommentHighlights(page: Page): Promise<number> {
  return page.locator('.comment-highlight').count();
}

// ── Tests: Blur-persist — input survives focus loss when content is present ───

test.describe('Unsaved comment guard - blur-persist', () => {
  test.describe.configure({ mode: 'serial' });

  test('clicking away from note comment with typed text keeps the input open', async ({ page }) => {
    await waitForEditorReady(page);
    const editor = page.locator('.ProseMirror');

    // Write two paragraphs so we can comment one and click the other
    await editor.click();
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.press(`${modifier}+A`);
    await page.keyboard.type('First line to comment on');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Second line to click on');

    // Select first paragraph and add comment
    const firstParagraph = editor.locator('p').first();
    await firstParagraph.click({ clickCount: 3 });
    await addCommentOnSelection(page);

    // Verify the comment edit field is visible
    const editField = commentEditField(page);
    await expect(editField).toBeVisible();

    // Type some text into the comment field
    await editField.click();
    await editField.type('This is an unsaved comment');

    // Click the second paragraph (outside the comment input)
    const secondParagraph = editor.locator('p').nth(1);
    await secondParagraph.click();
    await page.waitForTimeout(PANEL_SETTLE);

    // The comment edit field should STILL be visible (input not dismissed)
    await expect(editField).toBeVisible();

    // The highlight should still exist
    await expect.poll(() => countCommentHighlights(page), { timeout: 3000 }).toBeGreaterThan(0);
  });

  test('clicking away from note comment with NO text still discards it', async ({ page }) => {
    await waitForEditorReady(page);
    const editor = page.locator('.ProseMirror');

    await editor.click();
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.press(`${modifier}+A`);
    await page.keyboard.type('Click-away discard test');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Safe click target');

    const firstParagraph = editor.locator('p').first();
    await firstParagraph.click({ clickCount: 3 });
    await addCommentOnSelection(page);

    await expect.poll(() => countCommentHighlights(page), { timeout: 5000 }).toBeGreaterThan(0);

    // Click away WITHOUT typing anything
    const secondParagraph = editor.locator('p').nth(1);
    await secondParagraph.click();
    await page.waitForTimeout(PANEL_SETTLE);

    // Empty draft should be discarded
    await expect.poll(() => countCommentHighlights(page), { timeout: 5000 }).toBe(0);
    await expect(page.locator('[data-testid="comment-thread"]')).toHaveCount(0);
  });

  test('cancel on comment with content discards it (explicit cancel still works)', async ({
    page,
  }) => {
    await waitForEditorReady(page);
    await fillEditor(page, 'Cancel-with-content test');
    await selectAllInEditor(page);
    await addCommentOnSelection(page);

    const editField = commentEditField(page);
    await editField.click();
    await editField.type('Some typed text');

    // Explicitly cancel
    await page
      .locator('[data-testid="comment-thread"]')
      .first()
      .getByRole('button', { name: 'Cancel' })
      .click();
    await page.waitForTimeout(PANEL_SETTLE);

    // Thread and highlight should be gone (explicit cancel always discards)
    await expect.poll(() => countCommentHighlights(page), { timeout: 5000 }).toBe(0);
    await expect(page.locator('[data-testid="comment-thread"]')).toHaveCount(0);
  });

  test('Escape key on comment with content discards it (explicit escape still works)', async ({
    page,
  }) => {
    await waitForEditorReady(page);
    await fillEditor(page, 'Escape-with-content test');
    await selectAllInEditor(page);
    await addCommentOnSelection(page);

    const editField = commentEditField(page);
    await editField.click();
    await editField.type('Some escape text');

    // Press Escape
    await page.keyboard.press('Escape');
    await page.waitForTimeout(PANEL_SETTLE);

    // Thread and highlight should be gone (escape always discards)
    await expect.poll(() => countCommentHighlights(page), { timeout: 5000 }).toBe(0);
    await expect(page.locator('[data-testid="comment-thread"]')).toHaveCount(0);
  });
});
