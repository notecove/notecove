/**
 * E2E tests for LaTeX math markup rendering.
 *
 * Covers:
 *   Inline ($...$):
 *     - renders KaTeX inline within surrounding text
 *     - backspace after atom restores $latex$ text (cursor placed inside)
 *     - restored $latex$ text does NOT re-fire the input rule on subsequent typing
 *
 *   Block ($$...$$):
 *     - renders as KaTeX display block between paragraphs
 *     - works mid-line (not just when $$ is the only content on the line)
 *     - \sum/\prod render with limits above/below (displayMode: true)
 *     - backspace at start of next paragraph restores $$latex$$ text
 */

import { test, expect } from './fixtures';
import {
  waitForEditorReady,
  captureNoteIdForNewNoteWait,
  KEYBOARD_SETTLE,
} from './utils/e2e-wait-helpers';

test.describe.configure({ mode: 'serial' });

test.describe('Math rendering', () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page);
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();
    // Move from the h1 title placeholder into the body
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.press('Enter');
  });

  // ── Inline math ─────────────────────────────────────────────────────────────

  test('inline: $w^3$ renders KaTeX span within surrounding text', async ({ page }) => {
    const editor = page.locator('.ProseMirror[contenteditable="true"]');

    await editor.pressSequentially('this is a $w^3$ thing', { delay: 50 });
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const inlineMath = page.locator('.ProseMirror span[data-type="inline-math"]');
    await expect(inlineMath).toBeVisible({ timeout: 5000 });
    await expect(inlineMath.locator('.katex')).toBeVisible();

    // Text before and after must be in the same paragraph — not broken into blocks
    const para = page.locator('.ProseMirror p').first();
    await expect(para).toContainText('this is a');
    await expect(para).toContainText('thing');

    // Must NOT have produced a block math node
    await expect(page.locator('.ProseMirror div[data-type="block-math"]')).not.toBeVisible();
  });

  test('inline backspace: restores $latex$ text and cursor lands inside formula', async ({
    page,
  }) => {
    const editor = page.locator('.ProseMirror[contenteditable="true"]');

    await editor.pressSequentially('$e^x$', { delay: 50 });
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const inlineMath = page.locator('.ProseMirror span[data-type="inline-math"]');
    await expect(inlineMath).toBeVisible({ timeout: 5000 });

    // The input rule places the cursor immediately after the atom on creation.
    // Backspace from that position should restore $e^x$ text.
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    await expect(inlineMath).not.toBeVisible();
    const text = await editor.textContent();
    expect(text).toContain('$e^x$');
  });

  test('inline backspace then type: restored $latex$ does NOT re-render on subsequent typing', async ({
    page,
  }) => {
    const editor = page.locator('.ProseMirror[contenteditable="true"]');

    // Type inline math followed by more text
    await editor.pressSequentially('$e^x$ something', { delay: 50 });
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Position cursor between the atom and " something".
    // ArrowLeft 10 times moves back through " something" (10 chars) to just after the atom.
    // We avoid Home/ArrowRight because Home in headless Electron on macOS can move the
    // cursor to an unexpected position outside the paragraph.
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('ArrowLeft');
    }
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Backspace restores $e^x$ text
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Now move to end of line and type a space
    await page.keyboard.press('End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.type(' ');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // The formula must NOT have re-rendered — no katex element should be present
    await expect(page.locator('.ProseMirror span[data-type="inline-math"]')).not.toBeVisible();

    // The raw $e^x$ text must still be present as plain text
    const text = await editor.textContent();
    expect(text).toContain('$e^x$');
    expect(text).toContain('something');
  });

  // ── Block math ──────────────────────────────────────────────────────────────

  test('block: $$w^3$$ on its own line renders KaTeX display block', async ({ page }) => {
    const editor = page.locator('.ProseMirror[contenteditable="true"]');

    await editor.pressSequentially('this is a', { delay: 50 });
    await page.keyboard.press('Enter');
    await editor.pressSequentially('$$w^3$$', { delay: 50 });
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const blockMath = page.locator('.ProseMirror div[data-type="block-math"]');
    await expect(blockMath).toBeVisible({ timeout: 5000 });
    await expect(blockMath.locator('.katex')).toBeVisible();

    await page.keyboard.press('Enter');
    await editor.pressSequentially('thing', { delay: 50 });

    await expect(page.locator('.ProseMirror p').first()).toContainText('this is a');
    const allText = await editor.textContent();
    expect(allText).toContain('thing');

    // Block math must NOT have produced an inline span
    await expect(page.locator('.ProseMirror span[data-type="inline-math"]')).not.toBeVisible();
  });

  test('block: $$formula$$ mid-line creates a block node (not just at line start)', async ({
    page,
  }) => {
    const editor = page.locator('.ProseMirror[contenteditable="true"]');

    // Type prefix text then $$ mid-line
    await editor.pressSequentially('prefix $$x^2$$', { delay: 50 });
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // A block math node must have been created
    const blockMath = page.locator('.ProseMirror div[data-type="block-math"]');
    await expect(blockMath).toBeVisible({ timeout: 5000 });
    await expect(blockMath.locator('.katex')).toBeVisible();

    // "prefix" text should survive in a paragraph before the block node
    const firstPara = page.locator('.ProseMirror p').first();
    await expect(firstPara).toContainText('prefix');
  });

  test('block: \\sum renders with limits above/below (displayMode)', async ({ page }) => {
    const editor = page.locator('.ProseMirror[contenteditable="true"]');

    await editor.pressSequentially('$$\\sum_{i=0}^n i$$', { delay: 50 });
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const blockMath = page.locator('.ProseMirror div[data-type="block-math"]');
    await expect(blockMath).toBeVisible({ timeout: 5000 });

    // KaTeX display mode wraps output in .katex-display
    await expect(blockMath.locator('.katex-display')).toBeVisible();
  });

  test('block: formula survives when text is typed immediately after without cursor movement', async ({
    page,
  }) => {
    const editor = page.locator('.ProseMirror[contenteditable="true"]');

    // Type the formula — input rule fires on the final $
    await editor.pressSequentially('$$\\pi^3_4=9$$', { delay: 50 });
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const blockMath = page.locator('.ProseMirror div[data-type="block-math"]');
    await expect(blockMath).toBeVisible({ timeout: 5000 });

    // Type immediately without moving the cursor — the formula must survive
    await editor.pressSequentially('x', { delay: 50 });
    await page.waitForTimeout(KEYBOARD_SETTLE);

    await expect(blockMath).toBeVisible();
    await expect(blockMath.locator('.katex')).toBeVisible();
  });

  test('block backspace: cursor at start of next line restores $$latex$$ text', async ({
    page,
  }) => {
    const editor = page.locator('.ProseMirror[contenteditable="true"]');

    // The input rule places the cursor at the start of the paragraph immediately
    // after the block math. Backspace from there should restore $$w^3$$ text.
    // (Pressing Enter first would create an extra empty paragraph between the
    // block math and the cursor, causing the handler to miss the block math node.)
    await editor.pressSequentially('$$w^3$$', { delay: 50 });
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const blockMath = page.locator('.ProseMirror div[data-type="block-math"]');
    await expect(blockMath).toBeVisible({ timeout: 5000 });

    // Cursor is already at the start of the paragraph after the block math.
    // Backspace should restore $$w^3$$ text instead of deleting the node.
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    await expect(blockMath).not.toBeVisible();

    const text = await editor.textContent();
    expect(text).toContain('$$w^3$$');
  });
});
