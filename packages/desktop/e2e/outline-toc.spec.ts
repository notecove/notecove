/**
 * E2E Tests: Outline TOC Panel
 *
 * Tests the clickable table-of-contents sidebar that appears to the left of the
 * editor body when the viewport is wide enough and the setting is enabled.
 *
 * @see NOTE-xvn
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

// The component hides the TOC when the *editor panel container* is < 800px.
// The editor panel takes ~50% of the viewport (default [25,25,50] split), so
// the viewport must be > 1600px for the container to exceed the threshold.
// Use 1800px to give ample headroom.
const TOC_VISIBLE_VIEWPORT_WIDTH = 1800;
// A viewport width below which the editor container (~50%) stays under 800px,
// so the TOC auto-collapses on a wide→narrow transition.
const TOC_HIDDEN_WIDTH = 600;

async function createNoteWithHeadings(window: import('playwright').Page): Promise<void> {
  // Create a new note
  await window.getByTitle('Create note').click();
  await waitForEditorReady(window);

  const editor = window.locator('.ProseMirror');
  await editor.click();

  // Type a title and headings
  await window.keyboard.type('Outline TOC Test Note');
  await window.keyboard.press('Enter');
  // H1
  await window.keyboard.press('Enter');
  await window.keyboard.type('# Chapter One');
  await window.keyboard.press('Enter');
  // H2
  await window.keyboard.type('## Section 1.1');
  await window.keyboard.press('Enter');
  // H3
  await window.keyboard.type('### Subsection');
  await window.keyboard.press('Enter');
  // H1
  await window.keyboard.type('# Chapter Two');
  await window.keyboard.press('Enter');
}

test.describe('Outline TOC Panel', () => {
  test('TOC auto-collapses when editor container shrinks below threshold', async ({
    launchInstance,
    storageDir,
  }) => {
    const { window } = await launchInstance({ storageDir });
    await window.waitForLoadState('domcontentloaded');

    // Start wide so the TOC is visible
    await window.setViewportSize({ width: TOC_VISIBLE_VIEWPORT_WIDTH, height: 800 });

    await waitForEditorReady(window);
    await createNoteWithHeadings(window);

    // TOC should be visible at wide width
    const toc = window.locator('[data-testid="outline-toc"]');
    await expect(toc).toBeVisible({ timeout: 5000 });

    // Resize to narrow — auto-collapse should fire on the wide→narrow transition
    await window.setViewportSize({ width: TOC_HIDDEN_WIDTH, height: 800 });

    // TOC should now be hidden
    await expect(toc).not.toBeVisible({ timeout: 5000 });
  });

  test('TOC shows headings when editor container is wide enough', async ({
    launchInstance,
    storageDir,
  }) => {
    const { window } = await launchInstance({ storageDir });
    await window.waitForLoadState('domcontentloaded');

    // Make the window wide enough for the TOC panel
    await window.setViewportSize({ width: TOC_VISIBLE_VIEWPORT_WIDTH, height: 800 });

    await waitForEditorReady(window);
    await createNoteWithHeadings(window);

    // Wait for TOC items to appear
    const toc = window.locator('[data-testid="outline-toc"]');
    await expect(toc).toBeVisible({ timeout: 5000 });

    // Heading text should be listed
    await expect(
      window.locator('[data-testid="outline-toc-item"]', { hasText: 'Chapter One' })
    ).toBeVisible();
    await expect(
      window.locator('[data-testid="outline-toc-item"]', { hasText: 'Section 1.1' })
    ).toBeVisible();
    await expect(
      window.locator('[data-testid="outline-toc-item"]', { hasText: 'Subsection' })
    ).toBeVisible();
    await expect(
      window.locator('[data-testid="outline-toc-item"]', { hasText: 'Chapter Two' })
    ).toBeVisible();
  });

  test('TOC disappears when note has no headings', async ({ launchInstance, storageDir }) => {
    const { window } = await launchInstance({ storageDir });
    await window.waitForLoadState('domcontentloaded');
    await window.setViewportSize({ width: TOC_VISIBLE_VIEWPORT_WIDTH, height: 800 });
    await waitForEditorReady(window);

    // Create a note with no headings (just plain text)
    await window.getByTitle('Create note').click();
    await waitForEditorReady(window);

    const editor = window.locator('.ProseMirror');
    await editor.click();
    await window.keyboard.type('Just some plain text with no headings at all.');

    // TOC panel should not appear (no headings present)
    const toc = window.locator('[data-testid="outline-toc"]');
    await expect(toc).not.toBeVisible({ timeout: 3000 });
  });

  test('clicking a TOC heading scrolls to that heading', async ({ launchInstance, storageDir }) => {
    const { window } = await launchInstance({ storageDir });
    await window.waitForLoadState('domcontentloaded');
    await window.setViewportSize({ width: TOC_VISIBLE_VIEWPORT_WIDTH, height: 600 });
    await waitForEditorReady(window);

    // Create a note with many headings + content to make it scrollable
    await window.getByTitle('Create note').click();
    await waitForEditorReady(window);

    const editor = window.locator('.ProseMirror');
    await editor.click();

    // Add many paragraphs before the target heading to ensure scrolling is needed
    await window.keyboard.type('Intro paragraph');
    await window.keyboard.press('Enter');
    for (let i = 0; i < 20; i++) {
      await window.keyboard.type(
        `Line ${i + 1} of filler content to push the headings below the fold.`
      );
      await window.keyboard.press('Enter');
    }
    await window.keyboard.type('# Target Heading');
    await window.keyboard.press('Enter');
    await window.keyboard.type('Content below target heading.');

    // Wait for TOC to appear
    const toc = window.locator('[data-testid="outline-toc"]');
    await expect(toc).toBeVisible({ timeout: 5000 });

    // Record scroll position before click
    const scrollBefore = await window.evaluate(() => {
      const container = document.querySelector('[data-testid="editor-scroll-container"]');
      return container ? container.scrollTop : 0;
    });

    // Scroll editor to top first
    await window.evaluate(() => {
      const container = document.querySelector('[data-testid="editor-scroll-container"]');
      if (container) container.scrollTop = 0;
    });

    // Click the heading in the TOC
    const tocItem = window.locator('[data-testid="outline-toc-item"]', {
      hasText: 'Target Heading',
    });
    await expect(tocItem).toBeVisible();
    await tocItem.click();

    // After clicking, the editor should have scrolled
    await window.waitForTimeout(500);
    const scrollAfter = await window.evaluate(() => {
      const container = document.querySelector('[data-testid="editor-scroll-container"]');
      return container ? container.scrollTop : 0;
    });

    // The heading element should now be visible in the editor
    const headingEl = window.locator('.ProseMirror h1', { hasText: 'Target Heading' });
    await expect(headingEl).toBeVisible();

    // Scroll should have increased (heading was below fold)
    expect(scrollAfter).toBeGreaterThan(scrollBefore);
  });

  test('disabling the outline TOC setting hides the panel', async ({
    launchInstance,
    storageDir,
  }) => {
    const { window } = await launchInstance({ storageDir });
    await window.waitForLoadState('domcontentloaded');
    await window.setViewportSize({ width: TOC_VISIBLE_VIEWPORT_WIDTH, height: 800 });
    await waitForEditorReady(window);

    await createNoteWithHeadings(window);

    // Confirm TOC is initially visible
    const toc = window.locator('[data-testid="outline-toc"]');
    await expect(toc).toBeVisible({ timeout: 5000 });

    // Open Settings
    const isMac = process.platform === 'darwin';
    const modifier = isMac ? 'Meta' : 'Control';
    await window.keyboard.press(`${modifier}+Comma`);

    const settingsDialog = window.locator('[role="dialog"]', { hasText: 'Settings' });
    await expect(settingsDialog).toBeVisible({ timeout: 5000 });

    // Navigate to Appearance tab
    await window.locator('button[role="tab"]', { hasText: 'Appearance' }).click();

    // Find and toggle the "Show outline panel" switch OFF
    const outlineToggle = window
      .locator('label', { hasText: 'Show outline panel' })
      .locator('input[type="checkbox"]');
    await expect(outlineToggle).toBeChecked();
    await outlineToggle.click();
    await expect(outlineToggle).not.toBeChecked();

    // Close settings
    await window.locator('button', { hasText: 'Close' }).click();

    // TOC should now be hidden even though the viewport is wide enough
    await expect(toc).not.toBeVisible({ timeout: 3000 });
  });

  test('TOC updates in real time as headings are added', async ({ launchInstance, storageDir }) => {
    const { window } = await launchInstance({ storageDir });
    await window.waitForLoadState('domcontentloaded');
    await window.setViewportSize({ width: TOC_VISIBLE_VIEWPORT_WIDTH, height: 800 });
    await waitForEditorReady(window);

    // Create a blank note
    await window.getByTitle('Create note').click();
    await waitForEditorReady(window);

    const editor = window.locator('.ProseMirror');
    await editor.click();

    // Start with no headings — TOC should be absent
    await window.keyboard.type('Plain text only.');

    const toc = window.locator('[data-testid="outline-toc"]');
    await expect(toc).not.toBeVisible({ timeout: 2000 });

    // Add a heading
    await window.keyboard.press('Enter');
    await window.keyboard.type('# New Section');

    // TOC should appear with the new heading
    await expect(toc).toBeVisible({ timeout: 5000 });
    await expect(
      window.locator('[data-testid="outline-toc-item"]', { hasText: 'New Section' })
    ).toBeVisible();
  });
});
