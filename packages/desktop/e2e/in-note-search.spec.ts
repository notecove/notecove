/**
 * E2E tests for In-Note Search Functionality
 *
 * Tests the in-note search panel with case-sensitive option.
 * Note: Uses test helper to open panel instead of keyboard shortcuts
 * because Playwright keyboard simulation doesn't work reliably in Electron.
 */

import { test, expect } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  // Wait for app to be ready
  await page.waitForSelector('text=Folders', { timeout: 10000 });
  await waitForEditorReady(page);
});

test.describe('In-Note Search Panel - Basic Functionality', () => {
  test('should focus search input when cmd-f pressed while panel already open', async ({
    page,
  }) => {
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();
    await editor.type('Hello World');

    // Open search panel via test helper
    await page.evaluate(() => {
      (window as any).__test_setSearchPanelOpen(true);
    });

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    // Move focus away by clicking the editor
    await editor.click();
    await expect(searchInput).not.toBeFocused();

    // Dispatch the focus event (simulates what cmd-f does when panel is already open)
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('notecove:focusSearchInput'));
    });

    // Input should now be focused
    await expect(searchInput).toBeFocused({ timeout: 2000 });
  });

  test('should open search panel and not crash', async ({ page }) => {
    // Create a note first
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Type some content
    await editor.type('Hello World');

    // Open search panel using test helper (keyboard simulation doesn't work reliably in Electron E2E)
    await page.evaluate(() => {
      (window as any).__test_setSearchPanelOpen(true);
    });

    // Search panel should be visible
    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    // Verify app didn't crash - check that editor is still visible
    await expect(editor).toBeVisible();
  });

  test('should allow typing in search box without crashing', async ({ page }) => {
    // Create a note with content
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();
    await editor.type('Test content here');

    // Open search panel using test helper
    await page.evaluate(() => {
      (window as any).__test_setSearchPanelOpen(true);
    });

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible();

    // Type in search box
    await searchInput.fill('test');

    // Verify app didn't crash - search input should still be visible and editor too
    await expect(searchInput).toBeVisible();
    await expect(editor).toBeVisible();
    await expect(searchInput).toHaveValue('test');
  });

  test('should close search panel with Escape key', async ({ page }) => {
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Open search panel using test helper
    await page.evaluate(() => {
      (window as any).__test_setSearchPanelOpen(true);
    });

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible();

    // Close with Escape
    await page.keyboard.press('Escape');

    await expect(searchInput).not.toBeVisible();
  });

  test('should display case-sensitive checkbox', async ({ page }) => {
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Open search panel using test helper
    await page.evaluate(() => {
      (window as any).__test_setSearchPanelOpen(true);
    });

    // Check for case-sensitive checkbox
    const caseSensitiveLabel = page.locator('text=/case sensitive/i');
    await expect(caseSensitiveLabel).toBeVisible();
  });
});

test.describe('In-Note Search - Search Results', () => {
  test('should show match counter when searching', async ({ page }) => {
    // Create a note with searchable content
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Type content with multiple occurrences of a word
    await editor.type('apple banana apple cherry apple');

    // Open search panel using test helper
    await page.evaluate(() => {
      (window as any).__test_setSearchPanelOpen(true);
    });

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
    await searchInput.fill('apple');

    // Should show match counter (3/3 or 1/3 depending on which match is current)
    const matchCounter = page.locator('text=/[0-9]+\\/[0-9]+/');
    await expect(matchCounter).toBeVisible({ timeout: 5000 });
  });

  test('should show "No matches" when search term not found', async ({ page }) => {
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();
    await editor.type('Some content here');

    // Open search panel using test helper
    await page.evaluate(() => {
      (window as any).__test_setSearchPanelOpen(true);
    });

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
    await searchInput.fill('nonexistent');

    // Should show "No matches"
    await expect(page.getByRole('status').filter({ hasText: /no matches/i })).toBeVisible({
      timeout: 5000,
    });
  });

  test('should navigate to next match with Enter key', async ({ page }) => {
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Type content with multiple matches
    await editor.type('first match second match third match');

    // Open search panel using test helper
    await page.evaluate(() => {
      (window as any).__test_setSearchPanelOpen(true);
    });

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
    await searchInput.fill('match');

    // Should start at 1/3
    await expect(page.locator('text=1/3')).toBeVisible({ timeout: 5000 });

    // Press Enter to go to next match
    await searchInput.press('Enter');

    // Should now be at 2/3
    await expect(page.locator('text=2/3')).toBeVisible({ timeout: 5000 });
  });

  test('should navigate to previous match with Shift+Enter', async ({ page }) => {
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    await editor.type('one two three');

    // Open search and search for a word
    await page.keyboard.press('Meta+F');

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
    await searchInput.fill('o');

    // Wait for initial match counter to appear
    await expect(page.locator('text=/[0-9]+\\/[0-9]+/')).toBeVisible({ timeout: 5000 });

    // Move to next match
    await searchInput.press('Enter');

    const currentMatch = await page.locator('text=/[0-9]+\\/[0-9]+/').textContent();
    console.log('[Test] Current match after Enter:', currentMatch);

    // Navigate backwards with Shift+Enter
    await searchInput.press('Shift+Enter');

    const prevMatch = await page.locator('text=/[0-9]+\\/[0-9]+/').textContent();
    console.log('[Test] Current match after Shift+Enter:', prevMatch);

    // Should have navigated backwards (counter should be different)
    expect(prevMatch).not.toBe(currentMatch);
  });
});

test.describe('In-Note Search - Cleanup on Close', () => {
  test('should clear search highlights when panel is closed with Escape', async ({ page }) => {
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Type content with searchable text
    await editor.type('apple banana apple cherry apple');

    // Open search panel using test helper
    await page.evaluate(() => {
      (window as any).__test_setSearchPanelOpen(true);
    });

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
    await searchInput.fill('apple');

    // Verify highlights are present
    const highlights = editor.locator('.search-result');
    await expect(highlights.first()).toBeVisible({ timeout: 5000 });
    const highlightCount = await highlights.count();
    expect(highlightCount).toBe(3);

    // Close search panel with Escape
    await page.keyboard.press('Escape');

    // Verify search panel is closed
    await expect(searchInput).not.toBeVisible();

    // Verify highlights are cleared
    const highlightsAfterClose = editor.locator('.search-result');
    await expect(highlightsAfterClose).toHaveCount(0, { timeout: 5000 });
  });

  test('should clear search highlights when panel is closed with close button', async ({
    page,
  }) => {
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    await editor.type('test content test');

    // Open search panel using test helper
    await page.evaluate(() => {
      (window as any).__test_setSearchPanelOpen(true);
    });

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
    await searchInput.fill('test');

    // Verify highlights are present
    const highlights = editor.locator('.search-result');
    await expect(highlights.first()).toBeVisible({ timeout: 5000 });

    // Close with close button (specifically the search close button, not comment panel)
    const closeButton = page.locator('button[aria-label="Close search (Esc)"]');
    await closeButton.click();

    // Verify highlights are cleared
    const highlightsAfterClose = editor.locator('.search-result');
    await expect(highlightsAfterClose).toHaveCount(0, { timeout: 5000 });
  });

  test('should close search panel when switching notes', async ({ page }) => {
    // Create first note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();
    await editor.type('first note content');

    // Open search panel and search
    await page.keyboard.press('Meta+F');

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
    await searchInput.fill('first');

    // Verify search panel is open
    await expect(searchInput).toBeVisible();

    // Create a second note (this switches to it)
    await createButton.click();

    // Search panel should be closed after switching notes
    await expect(searchInput).not.toBeVisible({ timeout: 5000 });
  });

  test('should retain search term when reopening panel on same note', async ({ page }) => {
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();
    await editor.type('searchable content here');

    // Open search panel and enter a search term
    await page.keyboard.press('Meta+F');

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
    await searchInput.fill('searchable');

    // Close the panel
    await page.keyboard.press('Escape');
    await expect(searchInput).not.toBeVisible();

    // Reopen the panel
    await page.keyboard.press('Meta+F');
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    // Search term should be retained
    await expect(searchInput).toHaveValue('searchable');

    // And highlights should be reapplied
    const highlights = editor.locator('.search-result');
    await expect(highlights.first()).toBeVisible({ timeout: 5000 });
  });
});

test.describe('In-Note Search - Case Sensitivity', () => {
  test('should respect case-sensitive option', async ({ page }) => {
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Type mixed case content
    await editor.type('Test test TEST');

    // Open search
    await page.keyboard.press('Meta+F');

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    // Search without case-sensitive (should find all 3)
    await searchInput.fill('test');

    // Wait for match counter to appear
    await expect(page.locator('text=/[0-9]+\\/[0-9]+/')).toBeVisible({ timeout: 5000 });
    let matchCounter = await page.locator('text=/[0-9]+\\/[0-9]+/').textContent();
    console.log('[Test] Matches without case-sensitive:', matchCounter);

    // Enable case-sensitive
    const caseSensitiveCheckbox = page.locator('input[type="checkbox"]').first();
    await caseSensitiveCheckbox.click();

    // Should now find fewer matches (only lowercase "test")
    await expect(page.locator('text=/[12]\\/[12]/')).toBeVisible({ timeout: 5000 });

    matchCounter = await page.locator('text=/[0-9]+\\/[0-9]+/').textContent();
    console.log('[Test] Matches with case-sensitive:', matchCounter);
  });
});

test.describe('In-Note Search - Ticket Link Scroll', () => {
  test('should scroll ticket link chip into view when it is the current search match', async ({
    page,
  }) => {
    const sdId = await getFirstSdId(page);

    // Create a project and task so we have a real task ID/slug
    const project = await page.evaluate(async (id) => {
      return window.electronAPI.project.create({
        sdId: id,
        name: 'Link Scroll Test Project',
        slugPrefix: 'lnks',
      });
    }, sdId);

    const task = await page.evaluate(async (projectId) => {
      return window.electronAPI.task.create({
        projectId,
        title: 'ScrollTargetTask',
      });
    }, project.id);

    // Create a new note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Type 30 lines of padding to push the chip below the fold
    for (let i = 1; i <= 30; i++) {
      await page.keyboard.type(`Padding line ${i} to push the chip off screen`);
      await page.keyboard.press('Enter');
    }

    // Type the task link chip at the bottom
    await page.keyboard.type(`[[T:${task.id}|ScrollTargetTask]]`);

    // Wait for the chip to render
    const chip = page.locator('.ProseMirror .task-link');
    await expect(chip).toBeVisible({ timeout: 5000 });

    // Scroll the editor container back to the top so the chip is off-screen
    await page.evaluate(() => {
      const container = document.querySelector('[data-testid="editor-scroll-container"]');
      if (container) container.scrollTop = 0;
    });

    // Confirm chip is NOT in viewport before searching
    const chipInViewportBefore =
      (await chip.isVisible()) &&
      (await page.evaluate(
        (el) => {
          if (!el) return false;
          const rect = el.getBoundingClientRect();
          return rect.top < window.innerHeight && rect.bottom > 0;
        },
        await chip.elementHandle()
      ));
    console.log('[Test] Chip in viewport before search:', chipInViewportBefore);

    // Open search panel and search for the task title (matches the chip's display text)
    await page.evaluate(() => {
      (window as any).__test_setSearchPanelOpen(true);
    });

    const searchInput = page.locator('input[placeholder*="Find in note" i]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
    await searchInput.fill('ScrollTargetTask');

    // Wait for match counter — the link match should be found
    await expect(page.locator('text=/[0-9]+\\/[0-9]+/')).toBeVisible({ timeout: 5000 });

    // The chip should scroll into view (the bug: before fix this fails because
    // scrollToCurrentMatch only queries .search-result-current, not link matches)
    await expect(chip).toBeInViewport({ timeout: 3000 });
  });
});
