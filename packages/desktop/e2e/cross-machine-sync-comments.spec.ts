/**
 * Cross-Machine Sync E2E Tests - Comments
 *
 * Tests for comment sync across two app instances:
 * 1. Concurrent comment creation on same text - both threads preserved
 * 2. Comment content syncs live without note switch
 * 3. Replies sync live
 */

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { FileSyncSimulator, SimulatorLogger } from './utils/sync-simulator';
import { waitForFileSyncBarrier } from './cross-machine-sync-helpers';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

/** Select all text in ProseMirror editor and type new content, replacing existing content. */
async function fillEditor(page: Page, text: string): Promise<void> {
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  const editor = page.locator('.ProseMirror');
  await editor.click();
  await page.keyboard.press(`${modifier}+A`);
  await page.keyboard.type(text);
}

/** Select all text in ProseMirror editor using keyboard (enables comment button). */
async function selectAllInEditor(page: Page): Promise<void> {
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  const editor = page.locator('.ProseMirror');
  await editor.click();
  await page.keyboard.press(`${modifier}+A`);
}

test.describe('cross-machine sync - comments', () => {
  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sd1: string;
  let sd2: string;
  let simulator: FileSyncSimulator;

  test.beforeEach(async () => {
    const testId = Date.now().toString();

    // Create separate SD directories for each instance
    sd1 = mkdtempSync(join(tmpdir(), `notecove-comments-sd1-${testId}-`));
    sd2 = mkdtempSync(join(tmpdir(), `notecove-comments-sd2-${testId}-`));

    console.log('[Comments Sync] Test ID:', testId);
    console.log('[Comments Sync] SD1:', sd1);
    console.log('[Comments Sync] SD2:', sd2);
  });

  test.afterEach(async () => {
    console.log('[Comments Sync] Cleaning up...');

    if (simulator) {
      await simulator.stop();
    }

    // SD cleanup (instances are auto-cleaned by launchInstance)
    try {
      rmSync(sd1, { recursive: true, force: true });
      rmSync(sd2, { recursive: true, force: true });
      console.log('[Comments Sync] Cleanup complete');
    } catch (error) {
      console.error('[Comments Sync] Cleanup failed:', error);
    }
  });

  /**
   * Reloading the renderer right after launch can crash it inside Electron/V8
   * (EXC_BREAKPOINT in v8::internal::ThreadIsolation::LookupJitPageLocked,
   * "page.reload: Page crashed"), seen with Electron 44.4.3 on macOS 26. No app-level
   * readiness signal (editor ready, notes list loaded, sync barrier) avoids it; only
   * elapsed time since launch does (500ms: 1 of 7 crashed, 1500ms: none). Settle before
   * the profile-pickup reload.
   */
  const RELOAD_SETTLE_MS = 2000;

  /**
   * Helper to launch both instances with file sync simulator
   */
  async function launchBothInstances(
    launchInstance: (
      options?: import('./fixtures').LaunchInstanceOptions
    ) => Promise<import('./fixtures').ElectronInstance>
  ) {
    const logger = new SimulatorLogger({
      enabled: true,
      verbose: false,
      prefix: '[CommentSync]',
    });

    // Bidirectional sync
    simulator = new FileSyncSimulator(sd1, sd2, {
      syncDelayRange: [1000, 2000], // Fast sync for testing
      partialSyncProbability: 0.0, // No partial sync to avoid complexity
      partialSyncRatio: [0.5, 0.9],
      logger,
      bidirectional: true,
    });

    await simulator.start();
    // Simulator init settle: file watcher needs time to start monitoring
    await new Promise((resolve) => setTimeout(resolve, 500));

    // Launch instance 1 connected to SD1
    console.log('[Comments Sync] Launching instance 1 on SD1...');
    const inst1 = await launchInstance({
      name: 'comment-sync-inst-0001',
      storageDir: sd1,
    });
    instance1 = inst1.app;
    window1 = inst1.window;

    await waitForEditorReady(window1, { timeout: 30000 });

    // Configure profile for instance 1
    await window1.evaluate(async () => {
      await window.electronAPI.appState.set('username', 'User A');
      await window.electronAPI.appState.set('userHandle', 'user_a');
    });
    // Reload to pick up profile (TipTapEditor fetches profile on mount)
    await window1.waitForTimeout(RELOAD_SETTLE_MS);
    await window1.reload();
    await waitForEditorReady(window1, { timeout: 30000 });
    console.log('[Comments Sync] Instance 1 profile configured');

    // Launch instance 2 connected to SD2
    console.log('[Comments Sync] Launching instance 2 on SD2...');
    const inst2 = await launchInstance({
      name: 'comment-sync-inst-0002',
      storageDir: sd2,
    });
    instance2 = inst2.app;
    window2 = inst2.window;

    await waitForEditorReady(window2, { timeout: 30000 });

    // Configure profile for instance 2
    await window2.evaluate(async () => {
      await window.electronAPI.appState.set('username', 'User B');
      await window.electronAPI.appState.set('userHandle', 'user_b');
    });
    // Reload to pick up profile (TipTapEditor fetches profile on mount)
    await window2.waitForTimeout(RELOAD_SETTLE_MS);
    await window2.reload();
    await waitForEditorReady(window2, { timeout: 30000 });
    console.log('[Comments Sync] Instance 2 profile configured');

    // Wait for initial bidirectional sync to settle
    await waitForFileSyncBarrier(simulator);

    console.log('[Comments Sync] Both instances ready');
  }

  /**
   * Helper to count comment highlights in the editor
   */
  async function countCommentHighlights(window: Page): Promise<number> {
    const highlights = await window.locator('.comment-highlight').count();
    return highlights;
  }

  /**
   * Helper to get thread IDs from comment highlights
   */
  async function getCommentThreadIds(window: Page): Promise<string[]> {
    const threadIds = await window
      .locator('.comment-highlight')
      .evaluateAll((elements) =>
        elements
          .map((el) => el.getAttribute('data-thread-id'))
          .filter((id): id is string => id !== null)
      );
    return [...new Set(threadIds)]; // Unique thread IDs
  }

  /**
   * Helper to get the badge count from the view comments button
   */
  async function getCommentBadgeCount(window: Page): Promise<number> {
    // MUI Badge component uses .MuiBadge-badge class
    const badge = window.locator('[data-testid="view-comments-button"] .MuiBadge-badge');
    const isVisible = await badge.isVisible().catch(() => false);
    if (!isVisible) {
      return 0;
    }
    const text = await badge.textContent();
    return parseInt(text || '0', 10);
  }

  /**
   * Helper to open the comment sidebar and get visible thread count
   */
  async function openCommentSidebarAndCountThreads(window: Page): Promise<number> {
    // Click the view comments button to open sidebar
    const viewCommentsButton = window.locator('[data-testid="view-comments-button"]');
    await viewCommentsButton.click({ force: true });
    // Sidebar panel animation: no observable completion signal
    await window.waitForTimeout(500);

    // Count comment threads in the sidebar
    const threads = await window.locator('[data-testid="comment-thread"], .comment-thread').count();
    return threads;
  }

  /**
   * Helper to get author names from visible comment threads
   */
  async function getCommentAuthors(window: Page): Promise<string[]> {
    const authors = await window
      .locator('[data-testid="comment-author"], .comment-author')
      .allTextContents();
    return authors;
  }

  /**
   * Helper to delete a comment thread via the sidebar
   */
  async function deleteFirstComment(window: Page): Promise<void> {
    // Check if comment sidebar is already open by looking for comment threads
    const threads = window.locator('[data-testid="comment-thread"], .comment-thread');
    const sidebarIsOpen = (await threads.count().catch(() => 0)) > 0;

    if (!sidebarIsOpen) {
      // Move mouse away from toolbar to dismiss any tooltips
      await window.mouse.move(0, 0);

      // Open the comment sidebar
      const viewCommentsButton = window.locator('[data-testid="view-comments-button"]');
      await viewCommentsButton.click({ force: true });
      // Sidebar panel animation: no observable completion signal
      await window.waitForTimeout(500);
    }

    // Click the delete button on the first thread
    const deleteButton = window.locator('[data-testid="delete-thread-button"]').first();
    await deleteButton.click();

    // Confirm deletion in the dialog
    const confirmButton = window.locator('[data-testid="delete-confirm-button"]');
    await expect(confirmButton).toBeVisible({ timeout: 5000 });
    await confirmButton.click();
  }

  test('should sync comment from Instance A to Instance B', async ({ launchInstance }) => {
    await launchBothInstances(launchInstance);

    // Instance 1: Type some content
    const testText = 'This is test content for commenting';
    await fillEditor(window1, testText);

    // Verify content synced (retrying assertion handles debounce wait)
    const editor2 = window2.locator('.ProseMirror');
    await expect(editor2).toContainText(testText, { timeout: 10000 });

    console.log('[Comments Sync] Content synced, now adding comment...');

    // Instance 1: Select all text and add a comment
    await selectAllInEditor(window1);

    // Click the add comment button in the toolbar
    const addCommentButton1 = window1.locator('[data-testid="comment-button"]');
    await addCommentButton1.click();

    // Check for comment highlight in instance 1 using retrying assertion
    await expect.poll(() => countCommentHighlights(window1), { timeout: 30000 }).toBeGreaterThan(0);
    console.log('[Comments Sync] Instance 1 has comment highlight');

    // Wait for comment to sync to instance 2 using retrying assertion
    console.log('[Comments Sync] Waiting for comment to sync to instance 2...');
    await expect.poll(() => countCommentHighlights(window2), { timeout: 60000 }).toBeGreaterThan(0);
    console.log('[Comments Sync] Instance 2 has comment highlight');

    console.log('[Comments Sync] Comment synced successfully from Instance 1 to Instance 2');
  });

  test('rich-text comment authored on A renders with formatting on B', async ({
    launchInstance,
  }) => {
    await launchBothInstances(launchInstance);

    const testText = 'Text for a rich comment';
    await fillEditor(window1, testText);
    await expect(window2.locator('.ProseMirror')).toContainText(testText, { timeout: 30000 });

    await selectAllInEditor(window1);
    await window1.locator('[data-testid="comment-button"]').click();
    const composer = window1.getByRole('textbox', { name: 'Edit comment' });
    await composer.waitFor({ state: 'visible', timeout: 10000 });
    await composer.click();
    await window1.keyboard.type('**bold across machines** plain');
    await window1.locator('button:has-text("Save")').first().click();

    // B: open the comment panel once the comment has synced
    const badge2 = window2.locator('[data-testid="view-comments-button"] .MuiBadge-badge');
    await expect(badge2).toHaveText('1', { timeout: 60000 });
    await window2.locator('[data-testid="view-comments-button"]').click({ force: true });

    const threadOnB = window2.locator('[data-testid="comment-thread"]').first();
    await expect(threadOnB.locator('strong')).toHaveText('bold across machines', {
      timeout: 30000,
    });
  });

  test('should preserve both comments when created concurrently on different text portions', async ({
    launchInstance,
  }) => {
    await launchBothInstances(launchInstance);

    // First, establish shared content with multiple words
    const sharedText = 'Alpha Beta Gamma Delta';
    await fillEditor(window1, sharedText);

    // Retrying assertion handles debounce wait
    const editor2 = window2.locator('.ProseMirror');
    await expect(editor2).toContainText(sharedText, { timeout: 10000 });

    console.log('[Comments Sync] Shared content synced, creating concurrent comments...');

    // STOP the simulator briefly to allow concurrent editing
    await simulator.stop();
    console.log('[Comments Sync] Simulator stopped for concurrent edit simulation');

    // Instance 1: Select first word "Alpha" using keyboard
    // Go to start of line, then select word with Shift+Alt+Right (macOS word selection)
    const editor1 = window1.locator('.ProseMirror');
    await editor1.click();
    await window1.keyboard.press('Meta+ArrowLeft'); // Go to start of line
    await window1.keyboard.press('Shift+Alt+ArrowRight'); // Select first word
    const addCommentButton1 = window1.locator('[data-testid="comment-button"]');
    await addCommentButton1.click();

    console.log('[Comments Sync] Instance 1 added comment on first word');

    // Instance 2: Select last word "Delta" using keyboard
    // Go to end of line, then select word backward with Shift+Alt+Left
    await editor2.click();
    await window2.keyboard.press('Meta+ArrowRight'); // Go to end of line
    await window2.keyboard.press('Shift+Alt+ArrowLeft'); // Select last word
    const addCommentButton2 = window2.locator('[data-testid="comment-button"]');
    await addCommentButton2.click();

    console.log('[Comments Sync] Instance 2 added comment on last word');

    // Verify each instance has their own comment
    const threadIds1Before = await getCommentThreadIds(window1);
    const threadIds2Before = await getCommentThreadIds(window2);

    console.log('[Comments Sync] Instance 1 thread IDs before sync:', threadIds1Before);
    console.log('[Comments Sync] Instance 2 thread IDs before sync:', threadIds2Before);

    expect(threadIds1Before.length).toBeGreaterThan(0);
    expect(threadIds2Before.length).toBeGreaterThan(0);

    // Restart the simulator to sync changes
    await simulator.start();
    console.log('[Comments Sync] Simulator restarted for sync');

    // Use retrying assertions for bidirectional sync
    // Wait until both instances have 2 threads
    await expect.poll(() => getCommentThreadIds(window1), { timeout: 60000 }).toHaveLength(2);
    console.log('[Comments Sync] Instance 1 now has 2 threads');

    await expect.poll(() => getCommentThreadIds(window2), { timeout: 60000 }).toHaveLength(2);
    console.log('[Comments Sync] Instance 2 now has 2 threads');

    // Verify both instances have the same thread IDs
    const threadIds1After = await getCommentThreadIds(window1);
    const threadIds2After = await getCommentThreadIds(window2);
    console.log('[Comments Sync] Instance 1 thread IDs after sync:', threadIds1After);
    console.log('[Comments Sync] Instance 2 thread IDs after sync:', threadIds2After);
    expect(threadIds1After.sort()).toEqual(threadIds2After.sort());

    console.log('[Comments Sync] Both concurrent comments preserved and synced to both instances');
  });

  // ==========================================================================
  // BUG REPRODUCTION TESTS
  // These tests reproduce specific bugs found during manual testing
  // ==========================================================================

  test('comment sidebar should show synced comments (not just badge)', async ({
    launchInstance,
  }) => {
    // BUG: Badge shows 1 comment but sidebar is empty when clicked
    // Expected: When badge shows 1, clicking "view comments" should show 1 thread
    await launchBothInstances(launchInstance);

    // Instance 1: Create content and add a comment
    const testText = 'Text with a comment for sidebar test';
    await fillEditor(window1, testText);

    // Wait for content to sync to instance 2 (retrying assertion handles debounce wait)
    const editor2 = window2.locator('.ProseMirror');
    await expect(editor2).toContainText(testText, { timeout: 10000 });

    // Instance 1: Select all and add a comment
    await selectAllInEditor(window1);
    const addCommentButton = window1.locator('[data-testid="comment-button"]');
    await addCommentButton.click();

    console.log('[Comments Sync] Comment added on instance 1');

    // Wait for comment CRDT to sync to remote instance
    await waitForFileSyncBarrier(simulator);

    // Wait for comment to sync to instance 2 - use retrying assertion
    // Wait for badge to show 1 (this confirms sync happened)
    const badge2 = window2.locator('[data-testid="view-comments-button"] .MuiBadge-badge');
    await expect(badge2).toHaveText('1', { timeout: 60000 });
    console.log('[Comments Sync] Instance 2 badge shows 1');

    // Open the comment sidebar
    const viewCommentsButton = window2.locator('[data-testid="view-comments-button"]');
    await viewCommentsButton.click({ force: true });
    // Sidebar panel animation: no observable completion signal
    await window2.waitForTimeout(500);

    // Wait for the thread to appear in sidebar with retrying assertion
    const threads = window2.locator('[data-testid="comment-thread"], .comment-thread');
    await expect(threads).toHaveCount(1, { timeout: 10000 });
    console.log('[Comments Sync] Instance 2 sidebar shows 1 thread');

    console.log('[Comments Sync] Badge and sidebar counts match');
  });

  test('comments from B should appear on A without note switch', async ({ launchInstance }) => {
    // BUG: Comments created on B don't show on A unless A switches notes
    // Expected: Comments should sync live without requiring note switch
    await launchBothInstances(launchInstance);

    // Create shared content
    const testText = 'Shared content for bidirectional sync test';
    await fillEditor(window1, testText);

    // Wait for sync (retrying assertion handles debounce wait)
    const editor2 = window2.locator('.ProseMirror');
    await expect(editor2).toContainText(testText, { timeout: 30000 });

    console.log('[Comments Sync] Content synced to both instances');

    // Instance 2: Select all and add a comment
    await selectAllInEditor(window2);
    const addCommentButton2 = window2.locator('[data-testid="comment-button"]');
    await addCommentButton2.click();

    // Use retrying assertion for Instance B highlights
    await expect.poll(() => countCommentHighlights(window2), { timeout: 30000 }).toBeGreaterThan(0);
    console.log('[Comments Sync] Instance B has comment highlight');

    // Instance A: Check if comment highlight appears WITHOUT switching notes
    // Use retrying assertion instead of fixed wait + one-shot check
    console.log('[Comments Sync] Waiting for comment to sync to Instance A...');
    await expect.poll(() => countCommentHighlights(window1), { timeout: 60000 }).toBeGreaterThan(0);
    console.log('[Comments Sync] Instance A has comment highlight after sync');

    console.log('[Comments Sync] Comment from B synced to A without note switch');
  });

  test('comment deletion should sync live', async ({ launchInstance }) => {
    // BUG: When a comment is deleted on one instance, it doesn't sync to the other
    // Expected: Deletes should sync live like creates
    await launchBothInstances(launchInstance);

    // Create content and add a comment on instance 1
    const testText = 'Text for delete sync test';
    await fillEditor(window1, testText);

    // Wait for sync (retrying assertion handles debounce wait)
    const editor2 = window2.locator('.ProseMirror');
    await expect(editor2).toContainText(testText, { timeout: 30000 });

    // Instance 1: Select all and add a comment
    await selectAllInEditor(window1);
    const addCommentButton = window1.locator('[data-testid="comment-button"]');
    await addCommentButton.click();

    // Wait for comment to sync to instance 2 using retrying assertions
    await expect.poll(() => countCommentHighlights(window1), { timeout: 30000 }).toBeGreaterThan(0);
    console.log('[Comments Sync] Instance 1 has comment highlight');

    // Wait for comment CRDT to sync to remote instance
    await waitForFileSyncBarrier(simulator);

    await expect.poll(() => countCommentHighlights(window2), { timeout: 60000 }).toBeGreaterThan(0);
    console.log('[Comments Sync] Instance 2 has comment highlight');

    // Instance 1: Delete the comment
    console.log('[Comments Sync] Deleting comment on instance 1...');
    await deleteFirstComment(window1);

    // Wait for delete to complete on instance 1 using retrying assertion
    await expect.poll(() => countCommentHighlights(window1), { timeout: 30000 }).toBe(0);
    console.log('[Comments Sync] Instance 1 has no highlights after delete');

    // Wait for delete to sync to instance 2 using retrying assertion
    console.log('[Comments Sync] Waiting for delete to sync to instance 2...');
    await expect.poll(() => countCommentHighlights(window2), { timeout: 60000 }).toBe(0);
    console.log('[Comments Sync] Instance 2 has no highlights after sync');

    console.log('[Comments Sync] Comment deletion synced to instance B');
  });

  test('comment author should show profile name not anonymous', async ({ launchInstance }) => {
    // Verifies that author shows the configured profile name, not "Anonymous"
    await launchBothInstances(launchInstance);

    // Create content
    const testText = 'Text for author name test';
    await fillEditor(window1, testText);
    // Debounce save: no observable signal exists for auto-save flush
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Instance 1: Select all and add a comment
    await selectAllInEditor(window1);
    const addCommentButton = window1.locator('[data-testid="comment-button"]');
    await addCommentButton.click();

    // Debounce save: wait for CRDT write to flush to disk
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Check if comment sidebar is already open by looking for comment threads
    const commentThreads = window1.locator('[data-testid="comment-thread"], .comment-thread');
    const sidebarIsOpen = (await commentThreads.count().catch(() => 0)) > 0;

    if (!sidebarIsOpen) {
      // Move mouse away from toolbar to dismiss any tooltips
      await window1.mouse.move(0, 0);

      // Open comment sidebar to see the comment
      const viewCommentsButton = window1.locator('[data-testid="view-comments-button"]');
      await viewCommentsButton.click({ force: true });
      // Sidebar panel animation: no observable completion signal
      await window1.waitForTimeout(500);
    }

    // Get author names from the sidebar
    const authors = await getCommentAuthors(window1);
    console.log('[Comments Sync] Comment authors:', authors);

    // Author should be "User A" (the profile name we configured)
    expect(authors.length).toBeGreaterThan(0);
    expect(authors).toContain('User A');

    // Verify no anonymous authors
    const hasAnonymous = authors.some(
      (name) => name.toLowerCase().includes('anonymous') || name.trim() === ''
    );
    expect(hasAnonymous).toBe(false);

    console.log('[Comments Sync] Author name is "User A" as expected');
  });
});
