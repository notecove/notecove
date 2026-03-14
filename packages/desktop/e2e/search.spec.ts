/**
 * E2E tests for Note Search Functionality (Phase 2.5.3)
 *
 * Tests the search UI and FTS5 full-text search capabilities.
 */

import { test, expect, electron } from './fixtures';
import { MAIN_PATH } from './fixtures';
import {
  waitForAppReady,
  waitForEditorReady,
  waitForNoteCreated,
  DEBOUNCE_SAVE_PERIOD,
} from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  // Wait for app to be ready
  await page.waitForSelector('text=Folders', { timeout: 10000 });
  await waitForAppReady(page);
});

test.describe('Note Search UI', () => {
  test('should display search box in notes list panel', async ({ page }) => {
    // Look for search input in the notes list panel (middle panel)
    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();

    await expect(searchInput).toBeVisible();
    await expect(searchInput).toHaveAttribute('placeholder', /search/i);
  });

  test('should allow typing in search box', async ({ page }) => {
    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();

    await searchInput.click();
    await searchInput.fill('test query');

    await expect(searchInput).toHaveValue('test query');
  });

  test('should have clear button when search has text', async ({ page }) => {
    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();

    // Initially no clear button (or disabled)
    await searchInput.fill('');

    // Type text
    await searchInput.click();
    await searchInput.fill('test');

    // Clear button should appear (X icon or similar)
    const clearButton = middlePanel
      .locator('button[aria-label*="clear" i], button[aria-label*="reset" i]')
      .first();
    await expect(clearButton).toBeVisible();
  });
});

test.describe('Note Search Functionality', () => {
  test('should search note content and display results', async ({ page }) => {
    // Create a note with searchable content
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await waitForNoteCreated(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();
    await waitForEditorReady(page);
    const testContent =
      'Searchable Test Note\nThis note contains unique search terms like xyzabc123';
    await editor.type(testContent);
    // Wait for debounce save + FTS indexing (no observable signal)
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Now search for the unique term
    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();

    await searchInput.click();
    await searchInput.fill('xyzabc123');

    // Verify the note appears in results
    const notesList = middlePanel.locator('[role="list"], .notes-list, ul').first();
    await expect(notesList.locator('text=Searchable Test Note').first()).toBeVisible({
      timeout: 8000,
    });
  });

  test('should filter notes list based on search query', async ({ page }) => {
    // Create two notes with different content
    const createButton = page.getByTitle('Create note');

    // First note
    await createButton.click();
    await waitForNoteCreated(page);
    const editor = page.locator('.ProseMirror');
    await editor.click();
    // Use type() instead of fill() to properly trigger ProseMirror's input handling
    await editor.type('First Note About Cats');
    await page.keyboard.press('Enter');
    await editor.type('Cats are great pets');
    // Wait for debounce save + FTS indexing (no observable signal)
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Second note
    await createButton.click();
    await waitForNoteCreated(page);
    await editor.click();
    // Use type() instead of fill() to properly trigger ProseMirror's input handling
    await editor.type('Second Note About Dogs');
    await page.keyboard.press('Enter');
    await editor.type('Dogs are loyal companions');
    // Wait for debounce save + FTS indexing (no observable signal)
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Search for "cats"
    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();
    await searchInput.click();
    await searchInput.fill('cats');

    // Should see first note but not second
    const notesList = middlePanel;
    await expect(notesList.locator('text=First Note About Cats').first()).toBeVisible({
      timeout: 5000,
    });
    await expect(notesList.locator('text=Second Note About Dogs').first()).not.toBeVisible();

    // Clear search
    const clearButton = middlePanel
      .locator('button[aria-label*="clear" i], button[aria-label*="reset" i]')
      .first();
    await clearButton.click();

    // Both notes should be visible again
    await expect(notesList.locator('text=First Note About Cats').first()).toBeVisible();
    await expect(notesList.locator('text=Second Note About Dogs').first()).toBeVisible();
  });

  test('should show empty state when no search results', async ({ page }) => {
    // Search for something that doesn't exist
    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();

    await searchInput.click();
    await searchInput.fill('xyznonexistentterm999');

    // Should show "no results" message
    await expect(middlePanel.locator('text=/no results|no notes found/i')).toBeVisible({
      timeout: 5000,
    });
  });

  test('should persist search query across app restarts', async ({
    page,
    electronApp,
    testUserDataDir,
  }) => {
    // Enter a search query
    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();

    await searchInput.click();
    await searchInput.fill('persistent search');
    // Wait for search query to be persisted to appState (no observable signal)
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Close and reopen app
    await electronApp.close();

    // Relaunch with same userData
    const relaunchedApp = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
      },
      timeout: 60000,
    });

    try {
      const relaunchedPage = await relaunchedApp.firstWindow();
      await relaunchedPage.waitForSelector('text=Folders', { timeout: 10000 });
      await waitForAppReady(relaunchedPage);

      // Check that search query persisted
      const newMiddlePanel = relaunchedPage.locator('#middle-panel');
      const newSearchInput = newMiddlePanel.locator('input[type="text"]').first();

      await expect(newSearchInput).toHaveValue('persistent search');
    } finally {
      await relaunchedApp.close().catch(() => {});
    }
  });
});
