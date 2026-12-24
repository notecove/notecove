/**
 * E2E tests for Note Search Functionality (Phase 2.5.3)
 *
 * Tests the search UI and FTS5 full-text search capabilities.
 */

import { test, expect, electron } from './fixtures';
import { MAIN_PATH } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import {
  waitForAppReady,
  DEBOUNCE_SAVE_PERIOD,
  captureNoteIdForNewNoteWait,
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
    // Create a note with searchable content via IPC for reliability
    const sdId = await getFirstSdId(page);
    await page.evaluate(
      async ({ sdId }) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const id = await window.electronAPI.note.create(sdId, null as any, '');
        await window.electronAPI.note.updateTitle(
          id,
          'Searchable Test Note',
          'Searchable Test Note\nThis note contains unique search terms like xyzabc123'
        );
      },
      { sdId }
    );

    // Wait for FTS indexing to complete
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Now search for the unique term
    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();

    await searchInput.click();
    await searchInput.fill('xyzabc123');

    // Verify the note appears in results
    await expect(middlePanel.locator('text=Searchable Test Note').first()).toBeVisible({
      timeout: 8000,
    });
  });

  test('should filter notes list based on search query', async ({ page }) => {
    // Create two notes via IPC so their titles are reliably set in the notes list
    const sdId = await getFirstSdId(page);

    await page.evaluate(
      async ({ sdId }) => {
        // First note: title + content (content indexed by FTS)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const id1 = await window.electronAPI.note.create(sdId, null as any, '');
        await window.electronAPI.note.updateTitle(
          id1,
          'First Note About Cats',
          'First Note About Cats\nCats are great pets'
        );

        // Second note
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const id2 = await window.electronAPI.note.create(sdId, null as any, '');
        await window.electronAPI.note.updateTitle(
          id2,
          'Second Note About Dogs',
          'Second Note About Dogs\nDogs are loyal companions'
        );
      },
      { sdId }
    );

    // Wait for both notes to appear in the notes list
    const notesList = page.locator('#middle-panel');
    await expect(notesList.locator('text=First Note About Cats').first()).toBeVisible({
      timeout: 10000,
    });
    await expect(notesList.locator('text=Second Note About Dogs').first()).toBeVisible({
      timeout: 5000,
    });

    // Also wait for FTS indexing to complete (no observable signal)
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Search for "cats"
    const middlePanel = notesList;
    const searchInput = middlePanel.locator('input[type="text"]').first();
    await searchInput.click();
    await searchInput.fill('cats');

    // Should see first note but not second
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
    await expect(notesList.locator('text=First Note About Cats').first()).toBeVisible({
      timeout: 5000,
    });
    await expect(notesList.locator('text=Second Note About Dogs').first()).toBeVisible({
      timeout: 5000,
    });
  });

  test('should return FTS results even when SemanticSearchEnabled flag is on (regression)', async ({
    page,
  }) => {
    // Regression guard: the sidebar search must be FTS-only. If semantic search is ever
    // re-wired into handleSearchUnified, this test fails because the flag being on would
    // silently take a different path (or throw if embeddings unavailable).
    const sdId = await getFirstSdId(page);

    await page.evaluate(async () => {
      await window.electronAPI.appState.set('semanticSearchEnabled', 'true');
    });

    await page.evaluate(
      async ({ sdId }) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const id = await window.electronAPI.note.create(sdId, null as any, '');
        await window.electronAPI.note.updateTitle(
          id,
          'Semantic Flag On Note',
          'Semantic Flag On Note\nThis note has a unique term qqq-semflag-777'
        );
      },
      { sdId }
    );

    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();

    await searchInput.click();
    await searchInput.fill('qqq-semflag-777');

    await expect(middlePanel.locator('text=Semantic Flag On Note').first()).toBeVisible({
      timeout: 8000,
    });
  });

  test('should show empty state when no search results', async ({ page }) => {
    // Search for something that doesn't exist
    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();

    await searchInput.click();
    await searchInput.fill('xyznonexistentterm999');

    // Should show "no results" message
    // The list renders the message and an aria-live announcement says the same thing; check the
    // visible message (the announcement is covered by the a11y specs)
    await expect(middlePanel.getByText('No results found')).toBeVisible({
      timeout: 5000,
    });
  });

  test('should persist search query across app restarts', async ({
    page,
    electronApp,
    testUserDataDir,
  }) => {
    test.setTimeout(150000); // app close + relaunch can exceed 90 s under load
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
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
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
