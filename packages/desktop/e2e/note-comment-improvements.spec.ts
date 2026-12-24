/**
 * E2E Tests for Note Comment Improvements
 *
 * 1. Draft discard: comments shouldn't persist unless user saves them
 * 2. Resolved highlight hiding: resolved comment highlights hidden in editor
 * 3. Scroll preservation: comments pane scroll position preserved on resolve
 */

import { test, expect, type Page } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

const PANEL_SETTLE = 300; // comment panel open/close animation

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Type text into the editor, replacing any existing content. */
async function fillEditor(page: Page, text: string): Promise<void> {
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  const editor = page.locator('.ProseMirror');
  await editor.click();
  await page.keyboard.press(`${modifier}+A`);
  await page.keyboard.type(text);
}

/** Select all text in the editor (enables the comment toolbar button). */
async function selectAllInEditor(page: Page): Promise<void> {
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  const editor = page.locator('.ProseMirror');
  await editor.click();
  await page.keyboard.press(`${modifier}+A`);
}

/**
 * Add a comment on selected text via the toolbar button.
 * Returns after the comment panel is open and in edit mode.
 */
async function addCommentOnSelection(page: Page): Promise<void> {
  const addCommentBtn = page.locator('[data-testid="comment-button"]');
  await addCommentBtn.click();
  // Wait for the comment panel to open and thread to appear
  await expect(page.locator('[data-testid="comment-thread"]').first()).toBeVisible({
    timeout: 5000,
  });
}

/** Open the comment panel if not already open. */
async function openCommentPanel(page: Page): Promise<void> {
  const isVisible = await page
    .locator('[data-testid="comment-thread"]')
    .first()
    .isVisible()
    .catch(() => false);
  if (!isVisible) {
    await page.locator('[data-testid="view-comments-button"]').click({ force: true });
    await page.waitForTimeout(PANEL_SETTLE);
  }
}

/** Count visible comment highlights in the editor. */
async function countCommentHighlights(page: Page): Promise<number> {
  return page.locator('.comment-highlight').count();
}

/** Check if a comment highlight with a given threadId is resolved (has comment-resolved class). */
async function isHighlightResolved(page: Page, threadId: string): Promise<boolean> {
  return page.evaluate((id) => {
    const el = document.querySelector(`.comment-highlight[data-thread-id="${id}"]`);
    return el ? el.classList.contains('comment-resolved') : false;
  }, threadId);
}

/** Get the thread ID of the first comment highlight in the editor. */
async function getFirstHighlightThreadId(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const el = document.querySelector('.comment-highlight[data-thread-id]');
    return el ? el.getAttribute('data-thread-id') : null;
  });
}

/** Type text into the comment edit field and save. */
async function typeAndSaveComment(page: Page, text: string): Promise<void> {
  // The edit text field is a contenteditable div inside the CommentEditor (TipTap)
  const editField = page
    .locator('[data-testid="comment-thread"]')
    .first()
    .locator('[contenteditable="true"]');
  await editField.click();
  await editField.type(text);
  await page.getByRole('button', { name: 'Save' }).click();
  // Wait for save to complete (panel reloads threads)
  await page.waitForTimeout(PANEL_SETTLE);
}

/** Click the resolve button on the first visible comment thread. */
async function resolveFirstThread(page: Page): Promise<void> {
  const resolveBtn = page.locator('[data-testid="comment-thread"]').first().getByTitle('Resolve');
  await resolveBtn.click();
  await page.waitForTimeout(PANEL_SETTLE);
}

/** Click the reopen (unresolve) button on the first visible resolved thread. */
async function unresolveFirstThread(page: Page): Promise<void> {
  // Show resolved threads first
  const showResolvedBtn = page.getByRole('button', { name: /Show.*resolved/i });
  if (await showResolvedBtn.isVisible()) {
    await showResolvedBtn.click();
    await page.waitForTimeout(PANEL_SETTLE);
  }
  const reopenBtn = page.locator('[data-testid="comment-thread"]').first().getByTitle('Reopen');
  await reopenBtn.click();
  await page.waitForTimeout(PANEL_SETTLE);
}

// ── Tests: Issue 1 — Draft discard ────────────────────────────────────────────

test.describe('Note comment improvements - draft discard', () => {
  test.describe.configure({ mode: 'serial' });

  test('cancel on new empty comment discards it (no highlight, no thread)', async ({ page }) => {
    await waitForEditorReady(page);
    await fillEditor(page, 'Draft discard test content');
    await selectAllInEditor(page);
    await addCommentOnSelection(page);

    // Verify highlight was created
    await expect.poll(() => countCommentHighlights(page), { timeout: 5000 }).toBeGreaterThan(0);

    // Click Cancel (no text entered — draft)
    await page
      .locator('[data-testid="comment-thread"]')
      .first()
      .getByRole('button', { name: 'Cancel' })
      .click();
    await page.waitForTimeout(PANEL_SETTLE);

    // Highlight should be gone
    await expect.poll(() => countCommentHighlights(page), { timeout: 5000 }).toBe(0);

    // No threads should remain
    await expect(page.locator('[data-testid="comment-thread"]')).toHaveCount(0);
  });

  test('Escape on new empty comment discards it', async ({ page }) => {
    await waitForEditorReady(page);
    await fillEditor(page, 'Escape discard test');
    await selectAllInEditor(page);
    await addCommentOnSelection(page);

    await expect.poll(() => countCommentHighlights(page), { timeout: 5000 }).toBeGreaterThan(0);

    // Press Escape in the edit field
    const editField = page
      .locator('[data-testid="comment-thread"]')
      .first()
      .locator('[contenteditable="true"]');
    await editField.click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(PANEL_SETTLE);

    // Highlight should be gone
    await expect.poll(() => countCommentHighlights(page), { timeout: 5000 }).toBe(0);
    await expect(page.locator('[data-testid="comment-thread"]')).toHaveCount(0);
  });

  test('clicking away from new empty comment discards it', async ({ page }) => {
    await waitForEditorReady(page);
    // Write two paragraphs so we can comment one and click on the other (unhighlighted) one
    const editor = page.locator('.ProseMirror');
    await editor.click();
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.press(`${modifier}+A`);
    await page.keyboard.type('Highlighted line');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Safe click target');

    // Select only the first line by triple-clicking on it
    const firstParagraph = editor.locator('p').first();
    await firstParagraph.click({ clickCount: 3 });
    await addCommentOnSelection(page);

    await expect.poll(() => countCommentHighlights(page), { timeout: 5000 }).toBeGreaterThan(0);

    // Click on the second paragraph which is NOT inside a comment highlight
    const secondParagraph = editor.locator('p').nth(1);
    await secondParagraph.click();
    await page.waitForTimeout(PANEL_SETTLE);

    // Highlight should be gone
    await expect.poll(() => countCommentHighlights(page), { timeout: 5000 }).toBe(0);
  });

  test('cancel on non-empty comment does NOT discard it', async ({ page }) => {
    await waitForEditorReady(page);
    await fillEditor(page, 'Non-empty cancel test');
    await selectAllInEditor(page);
    await addCommentOnSelection(page);

    await expect.poll(() => countCommentHighlights(page), { timeout: 5000 }).toBeGreaterThan(0);

    // Type some text then cancel
    const editField = page
      .locator('[data-testid="comment-thread"]')
      .first()
      .locator('[contenteditable="true"]');
    await editField.click();
    await editField.type('This is my comment');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.waitForTimeout(PANEL_SETTLE);

    // Now go into edit again and cancel
    await page.locator('[data-testid="comment-thread"]').first().click();
    const editBtn = page
      .locator('[data-testid="comment-thread"]')
      .first()
      .getByTitle('Edit comment');
    await editBtn.click();
    await page
      .locator('[data-testid="comment-thread"]')
      .first()
      .getByRole('button', { name: 'Cancel' })
      .click();
    await page.waitForTimeout(PANEL_SETTLE);

    // Thread should still exist
    await expect(page.locator('[data-testid="comment-thread"]')).toHaveCount(1);
    // Highlight should still exist
    await expect.poll(() => countCommentHighlights(page), { timeout: 3000 }).toBeGreaterThan(0);
  });
});

// ── Tests: Issue 2 — Resolved highlight hiding ────────────────────────────────

test.describe('Note comment improvements - resolved highlight hiding', () => {
  test.describe.configure({ mode: 'serial' });

  test('resolving a comment hides its in-text highlight', async ({ page }) => {
    await waitForEditorReady(page);
    await fillEditor(page, 'Resolved highlight test');
    await selectAllInEditor(page);
    await addCommentOnSelection(page);

    // Save a comment so we can resolve it
    await typeAndSaveComment(page, 'A comment to resolve');

    const threadId = await getFirstHighlightThreadId(page);
    expect(threadId).toBeTruthy();

    // Highlight should be visible before resolve
    await expect(page.locator(`.comment-highlight[data-thread-id="${threadId}"]`)).toBeVisible();

    // Resolve the thread
    await resolveFirstThread(page);

    // Highlight should have comment-resolved class (hidden)
    await expect.poll(() => isHighlightResolved(page, threadId!), { timeout: 5000 }).toBe(true);
  });

  test('unresolving a comment restores its in-text highlight', async ({ page }) => {
    await waitForEditorReady(page);
    await fillEditor(page, 'Unresolve highlight test');
    await selectAllInEditor(page);
    await addCommentOnSelection(page);
    await typeAndSaveComment(page, 'A comment to unresolve');

    const threadId = await getFirstHighlightThreadId(page);
    expect(threadId).toBeTruthy();

    // Resolve
    await resolveFirstThread(page);
    await expect.poll(() => isHighlightResolved(page, threadId!), { timeout: 5000 }).toBe(true);

    // Unresolve
    await unresolveFirstThread(page);
    await expect.poll(() => isHighlightResolved(page, threadId!), { timeout: 5000 }).toBe(false);
  });
});

// ── Tests: Issue 3 — Scroll preservation ─────────────────────────────────────

test.describe('Note comment improvements - scroll preservation', () => {
  test.describe.configure({ mode: 'serial' });

  test('resolving does not show loading spinner (no flicker)', async ({ page }) => {
    await waitForEditorReady(page);
    await fillEditor(page, 'Scroll preservation test');

    // Add a comment and save it
    await selectAllInEditor(page);
    await addCommentOnSelection(page);
    await typeAndSaveComment(page, 'Thread to resolve');

    // Verify comment panel is showing thread (not spinner)
    await expect(page.locator('[data-testid="comment-thread"]')).toBeVisible();

    // Listen for spinner appearance during resolve
    let spinnerAppearedDuringResolve = false;
    const spinner = page.locator('.MuiCircularProgress-root');

    // Resolve and immediately check for spinner
    const resolveBtn = page.locator('[data-testid="comment-thread"]').first().getByTitle('Resolve');
    await resolveBtn.click();

    // Check for spinner in the next 500ms — it should NOT appear
    for (let i = 0; i < 5; i++) {
      await page.waitForTimeout(100);
      if (await spinner.isVisible().catch(() => false)) {
        spinnerAppearedDuringResolve = true;
        break;
      }
    }

    expect(spinnerAppearedDuringResolve).toBe(false);
  });
});
