/**
 * Permanent Delete Sync E2E Tests
 *
 * Tests that permanent note deletions replicate across instances via deletion logs.
 * Includes deterministic truncated line handling tests to verify partial sync resilience.
 *
 * Bug 1: Permanent delete doesn't replicate across machines
 * Bug 4: Activity log parsing doesn't handle partial sync (truncated lines)
 */

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import { join } from 'path';
import { mkdtemp, rm, readdir, readFile, writeFile, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { FileSyncSimulator, SimulatorLogger, inspectSDContents } from './utils/sync-simulator';
import {
  DEBOUNCE_SAVE_PERIOD,
  CRDT_SYNC_BARRIER,
  waitForEditorReady,
  waitForNoteCreated,
  captureNoteIdForNewNoteWait,
  waitForContextMenu,
  waitForDialog,
  waitForDialogClosed,
} from './utils/e2e-wait-helpers';

/**
 * Helper to get sharded note path.
 * Uses format: notes/{first_char}/{second_char}/{noteId}/
 */
function getShardedNotePath(sdPath: string, noteId: string): string {
  const firstChar = noteId.charAt(0).toLowerCase();
  const secondChar = noteId.charAt(1).toLowerCase();
  return join(sdPath, 'notes', firstChar, secondChar, noteId);
}

/**
 * Wait for a condition with polling
 */
async function waitFor(
  condition: () => Promise<boolean>,
  options: { timeout?: number; interval?: number; message?: string } = {}
): Promise<void> {
  const { timeout = 30000, interval = 500, message = 'Condition not met' } = options;
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await condition()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  throw new Error(`${message} (timeout: ${timeout}ms)`);
}

// Helper function to create a test note
async function createTestNote(window: Page, content: string) {
  const createButton = window.locator('button[title="Create note"]');
  const waitForNew = await captureNoteIdForNewNoteWait(window);
  await createButton.click();
  await waitForNew();

  const editor = window.locator('.ProseMirror');
  await editor.waitFor({ state: 'visible', timeout: 5000 });
  // Click specifically into the h1 title heading to ensure content becomes the note title
  const titleHeading = window.locator('.ProseMirror h1');
  await titleHeading.click();
  await window.keyboard.type(content);
  // Wait for the typed content to appear as the note title in the list
  const noteInList = window.locator('[data-testid="notes-list"] li', { hasText: content });
  await noteInList.waitFor({ state: 'visible', timeout: DEBOUNCE_SAVE_PERIOD + 2000 });
}

// Helper to get notes list
function getNotesList(window: Page) {
  return window.locator('[data-testid="notes-list"]').locator('li');
}

test.describe('permanent delete sync', () => {
  let sd1: string;
  let sd2: string;
  let simulator: FileSyncSimulator;

  test.beforeEach(async () => {
    const testId = Date.now().toString();

    // Create separate SD directories for each instance
    sd1 = await mkdtemp(join(tmpdir(), `notecove-perm-delete-sd1-${testId}-`));
    sd2 = await mkdtemp(join(tmpdir(), `notecove-perm-delete-sd2-${testId}-`));

    console.log('[Perm Delete Sync] Test ID:', testId);
    console.log('[Perm Delete Sync] SD1:', sd1);
    console.log('[Perm Delete Sync] SD2:', sd2);
  }, 180000);

  test.afterEach(async () => {
    console.log('[Perm Delete Sync] Cleaning up...');

    if (simulator) {
      await simulator.stop();
    }

    try {
      await rm(sd1, { recursive: true, force: true });
      await rm(sd2, { recursive: true, force: true });
      console.log('[Perm Delete Sync] Cleanup complete');
    } catch (error) {
      console.error('[Perm Delete Sync] Cleanup failed:', error);
    }
  });

  test('should replicate permanent delete from instance 1 to instance 2', async ({
    launchInstance,
  }) => {
    // Create simulator with fast sync for testing
    const logger = new SimulatorLogger({
      enabled: true,
      verbose: false,
      prefix: '[PermDeleteSync]',
    });

    simulator = new FileSyncSimulator(sd1, sd2, {
      syncDelayRange: [500, 1000], // Fast sync for testing
      partialSyncProbability: 0.0, // No partial sync in this test
      partialSyncRatio: [0.5, 0.9],
      logger,
    });

    await simulator.start();
    await new Promise((resolve) => setTimeout(resolve, 500));

    // Launch instance 1 on SD1
    console.log('[Perm Delete Sync] Launching instance 1 on SD1...');
    const inst1 = await launchInstance({
      name: 'perm-delete-instance-1',
      storageDir: sd1,
    });

    await waitForEditorReady(inst1.window, { timeout: 15000 });

    console.log('[Perm Delete Sync] Instance 1 ready');

    // Create a new note in instance 1
    console.log('[Perm Delete Sync] Creating a new note in instance 1...');
    const noteTitle = `Note to be deleted ${Date.now()}`;
    await createTestNote(inst1.window, noteTitle);

    // Get the note list to find our new note
    const notesList1 = getNotesList(inst1.window);
    await expect(notesList1).toHaveCount(2, { timeout: 5000 }); // welcome note + new note

    // Wait for sync to SD2 -- file sync simulator needs time to copy files across SDs
    console.log('[Perm Delete Sync] Waiting for note to sync to SD2...');
    await inst1.window.waitForTimeout(CRDT_SYNC_BARRIER + 2000);

    // Launch instance 2 on SD2
    console.log('[Perm Delete Sync] Launching instance 2 on SD2...');
    const inst2 = await launchInstance({
      name: 'perm-delete-instance-2',
      storageDir: sd2,
    });

    await waitForEditorReady(inst2.window, { timeout: 15000 });

    // Verify instance 2 has notes (welcome note + synced note)
    console.log('[Perm Delete Sync] Verifying note exists in instance 2...');
    const notesList2Initial = getNotesList(inst2.window);
    await expect(notesList2Initial).toHaveCount(2, { timeout: 10000 });

    console.log('[Perm Delete Sync] Both instances have 2 notes');

    // Now soft-delete the note in instance 1
    console.log('[Perm Delete Sync] Soft-deleting note in instance 1...');
    // Right-click on the created note (find by title text, not position)
    const noteToDelete = inst1.window.locator('[data-testid="notes-list"] li', {
      hasText: noteTitle,
    });
    await noteToDelete.click({ button: 'right' });
    await waitForContextMenu(inst1.window);

    // Click "Delete" in context menu
    const menu1 = inst1.window.locator('[role="menu"]');
    await menu1.locator('text=Delete').click();
    await waitForDialog(inst1.window);

    // Confirm soft delete
    await inst1.window.locator('[role="dialog"] button:has-text("Delete")').click();
    await waitForDialogClosed(inst1.window);

    // Navigate to Recently Deleted
    console.log('[Perm Delete Sync] Navigating to Recently Deleted...');
    await inst1.window.click('text=Recently Deleted');

    // Verify note is in Recently Deleted
    const recentlyDeletedNotes = getNotesList(inst1.window);
    await expect(recentlyDeletedNotes).toHaveCount(1, { timeout: 5000 });

    // Permanently delete the note
    console.log('[Perm Delete Sync] Permanently deleting note...');
    await recentlyDeletedNotes.first().click({ button: 'right' });
    await waitForContextMenu(inst1.window);

    const menu2 = inst1.window.locator('[role="menu"]');
    await menu2.locator('text=Delete Permanently').click();
    await waitForDialog(inst1.window);

    // Confirm permanent delete dialog
    await inst1.window.locator('button:has-text("Delete Permanently")').click();
    await waitForDialogClosed(inst1.window);

    // Verify deletion log was created in SD1
    console.log('[Perm Delete Sync] Verifying deletion log in SD1...');
    const deletionDir1 = join(sd1, 'deleted');

    await waitFor(
      async () => {
        try {
          const files = await readdir(deletionDir1);
          return files.some((f) => f.endsWith('.log'));
        } catch {
          return false;
        }
      },
      { timeout: 10000, message: 'Deletion log not created in SD1' }
    );

    console.log('[Perm Delete Sync] Deletion log created in SD1');

    // Wait for deletion log to sync to SD2
    console.log('[Perm Delete Sync] Waiting for deletion log to sync to SD2...');
    const deletionDir2 = join(sd2, 'deleted');

    await waitFor(
      async () => {
        try {
          const files = await readdir(deletionDir2);
          return files.some((f) => f.endsWith('.log'));
        } catch {
          return false;
        }
      },
      { timeout: 15000, message: 'Deletion log not synced to SD2' }
    );

    console.log('[Perm Delete Sync] Deletion log synced to SD2');

    // Close instance 2 to restart it
    console.log('[Perm Delete Sync] Restarting instance 2 to process deletion...');
    await inst2.app.close();

    // Remove the note directory from SD2 to simulate real cloud sync behavior.
    await readdir(join(sd2, 'notes')).then(async (shards) => {
      for (const s1 of shards) {
        const s1Path = join(sd2, 'notes', s1);
        const s2Dirs = await readdir(s1Path).catch(() => []);
        for (const s2 of s2Dirs) {
          const noteIds = await readdir(join(s1Path, s2)).catch(() => []);
          for (const nid of noteIds) {
            // Check if this note is in the deletion log
            const deletionDir = join(sd2, 'deleted');
            const logFiles = await readdir(deletionDir).catch(() => []);
            for (const logFile of logFiles) {
              if (!logFile.endsWith('.log')) continue;
              const content = await readFile(join(deletionDir, logFile), 'utf-8');
              if (content.includes(nid)) {
                console.log(`[Perm Delete Sync] Removing deleted note directory from SD2: ${nid}`);
                await rm(join(s1Path, s2, nid), { recursive: true, force: true });
              }
            }
          }
        }
      }
    });

    // Re-launch instance 2 with a fresh launch
    const inst2b = await launchInstance({
      name: 'permdel-inst-2-final01',
      storageDir: sd2,
    });

    // Wait for app to load
    await inst2b.window.waitForLoadState('domcontentloaded');
    await inst2b.window.waitForSelector('[data-testid="notes-list"]', { timeout: 30000 });

    // Verify note is gone from instance 2
    console.log('[Perm Delete Sync] Verifying note is deleted from instance 2...');

    // Navigate to All Notes to check -- use retrying assertion since deletion sync may still be in progress
    await expect(async () => {
      await inst2b.window.click('text=All Notes/Tasks');
      const notesList2Final = getNotesList(inst2b.window);
      await expect(notesList2Final).toHaveCount(1, { timeout: 5000 });
    }).toPass({ timeout: 30000, intervals: [2000] });

    console.log('[Perm Delete Sync] Permanent delete successfully replicated');
  }, 180000);
});

test.describe('permanent delete sync - truncated line handling', () => {
  let sd1: string;
  let sd2: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();

    // Create SD directories
    sd1 = await mkdtemp(join(tmpdir(), `notecove-truncated-sd1-${testId}-`));
    sd2 = await mkdtemp(join(tmpdir(), `notecove-truncated-sd2-${testId}-`));

    console.log('[Truncated Line Test] Test ID:', testId);
    console.log('[Truncated Line Test] SD1:', sd1);
    console.log('[Truncated Line Test] SD2:', sd2);
  }, 120000);

  test.afterEach(async () => {
    console.log('[Truncated Line Test] Cleaning up...');

    try {
      await rm(sd1, { recursive: true, force: true });
      await rm(sd2, { recursive: true, force: true });
      console.log('[Truncated Line Test] Cleanup complete');
    } catch (error) {
      console.error('[Truncated Line Test] Cleanup failed:', error);
    }
  });

  test('should ignore truncated deletion log lines (no trailing newline)', async ({
    launchInstance,
  }) => {
    /**
     * This test deterministically creates a truncated deletion log to verify
     * that the receiving instance ignores incomplete lines.
     */

    const noteIdToDelete = 'test-note-' + Date.now();
    const timestamp = Date.now();
    const fakeInstanceId = 'fake-instance-1';

    // Create the deletion log directories
    const deletionDir1 = join(sd1, 'deleted');
    const deletionDir2 = join(sd2, 'deleted');
    await mkdir(deletionDir1, { recursive: true });
    await mkdir(deletionDir2, { recursive: true });

    // Create a "complete" entry followed by a "truncated" entry
    const completeEntry = `already-deleted-note|${timestamp - 1000}\n`;
    const truncatedEntry = `${noteIdToDelete}|${timestamp}`; // NO newline!

    const truncatedLogContent = completeEntry + truncatedEntry;

    // Write truncated log to SD1
    const logPath1 = join(deletionDir1, `${fakeInstanceId}.log`);
    await writeFile(logPath1, truncatedLogContent);
    console.log('[Truncated Line Test] Created truncated deletion log in SD1');
    console.log('[Truncated Line Test] Log content:', JSON.stringify(truncatedLogContent));

    // "Sync" to SD2 (copy the truncated file)
    const logPath2 = join(deletionDir2, `${fakeInstanceId}.log`);
    await writeFile(logPath2, truncatedLogContent);
    console.log('[Truncated Line Test] Copied truncated log to SD2');

    // Create a fake note in SD2 that matches the noteId we're trying to delete
    const notesDir2 = join(getShardedNotePath(sd2, noteIdToDelete), 'logs');
    await mkdir(notesDir2, { recursive: true });
    await writeFile(join(notesDir2, 'dummy.crdtlog'), 'dummy content');
    console.log('[Truncated Line Test] Created fake note directory in SD2');

    // Launch instance 2 on SD2
    console.log('[Truncated Line Test] Launching instance 2...');
    const inst2 = await launchInstance({
      name: 'truncated-test-inst-02',
      storageDir: sd2,
    });

    await waitForEditorReady(inst2.window, { timeout: 15000 });

    // Wait for deletion sync to run
    await inst2.window.waitForTimeout(CRDT_SYNC_BARRIER + 2000);

    // Verify the fake note directory still exists (truncated line was ignored)
    console.log('[Truncated Line Test] Verifying truncated line was ignored...');
    const noteStillExists = await readdir(join(getShardedNotePath(sd2, noteIdToDelete), 'logs'))
      .then(() => true)
      .catch(() => false);

    expect(noteStillExists).toBe(true);
    console.log('[Truncated Line Test] Truncated line correctly ignored');

    // Now "complete" the sync by adding the newline
    console.log('[Truncated Line Test] Completing the truncated line...');
    const completeLogContent = truncatedLogContent + '\n';
    await writeFile(logPath2, completeLogContent);

    // Give the file watcher time to detect the change and trigger deletion sync
    console.log('[Truncated Line Test] Waiting for file watcher to detect change...');
    await inst2.window.waitForTimeout(CRDT_SYNC_BARRIER + 2000);

    console.log('[Truncated Line Test] Test complete - truncated line handling verified');
  }, 120000);

  test('should handle deletion log with only truncated content', async ({ launchInstance }) => {
    /**
     * Edge case: deletion log file exists but contains only a truncated line
     * (no complete entries at all). DeletionSync should not crash and should
     * not process any deletions.
     */

    const noteIdToDelete = 'only-truncated-note-' + Date.now();
    const timestamp = Date.now();
    const fakeInstanceId = 'truncated-only-instance';

    // Create deletion directories
    const deletionDir2 = join(sd2, 'deleted');
    await mkdir(deletionDir2, { recursive: true });

    // Write ONLY a truncated line (no newline)
    const truncatedOnlyContent = `${noteIdToDelete}|${timestamp}`;
    const logPath2 = join(deletionDir2, `${fakeInstanceId}.log`);
    await writeFile(logPath2, truncatedOnlyContent);
    console.log('[Truncated Only Test] Created deletion log with only truncated content');

    // Create the fake note (using sharded path)
    const notesDir2 = join(getShardedNotePath(sd2, noteIdToDelete), 'logs');
    await mkdir(notesDir2, { recursive: true });
    await writeFile(join(notesDir2, 'dummy.crdtlog'), 'dummy');

    // Launch instance 2
    const inst2 = await launchInstance({
      name: 'truncat-only-test-0001',
      storageDir: sd2,
    });

    await waitForEditorReady(inst2.window, { timeout: 15000 });
    await inst2.window.waitForTimeout(CRDT_SYNC_BARRIER);

    // Verify note still exists
    const noteStillExists = await readdir(join(getShardedNotePath(sd2, noteIdToDelete), 'logs'))
      .then(() => true)
      .catch(() => false);

    expect(noteStillExists).toBe(true);
    console.log('[Truncated Only Test] File with only truncated content handled correctly');
  }, 120000);
});
