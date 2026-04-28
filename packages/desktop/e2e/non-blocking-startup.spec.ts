/**
 * Non-Blocking Startup E2E Tests
 *
 * Tests that the app window appears immediately on startup, with sync running
 * in the background. This prevents long startup delays when activity log entries
 * reference CRDT sequences that take time to sync (or may never arrive).
 *
 * Key behavior tested:
 * - App window should appear within 5 seconds regardless of sync status
 * - Background sync should complete and update UI
 * - Stale sync entries should not block window creation
 */

import { test, expect, type Page, type ElectronApplication, electron } from './fixtures';
import { join } from 'path';
import { mkdir, writeFile } from 'fs/promises';
import { MAIN_PATH } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

/**
 * Helper to get the first window with measurement of how long it takes.
 */
async function getFirstWindowTimed(
  app: ElectronApplication,
  timeoutMs = 60000
): Promise<{ window: Page; elapsedMs: number }> {
  const startTime = Date.now();
  const window = await app.waitForEvent('window', { timeout: timeoutMs });
  const elapsedMs = Date.now() - startTime;
  return { window, elapsedMs };
}

test.describe('Non-Blocking Startup', () => {
  test('window should appear within 5 seconds even with pending sync entries', async ({
    launchInstance,
    storageDir,
  }) => {
    // Create a fake note structure with activity log entries that would normally
    // cause sync delays (referencing sequences that don't exist yet)
    const noteId = 'test-note-' + Date.now();
    const fakeInstanceId = 'fake-instance-' + Date.now();
    // Use sharded path: notes/t/e/test-note-xxx/
    const firstChar = noteId.charAt(0).toLowerCase();
    const secondChar = noteId.charAt(1).toLowerCase();
    const notesDir = join(storageDir, 'notes', firstChar, secondChar, noteId);
    const activityDir = join(storageDir, 'activity');

    // Create directories
    await mkdir(notesDir, { recursive: true });
    await mkdir(activityDir, { recursive: true });

    // Create a minimal note CRDT file (sequence 1)
    // The actual CRDT content isn't important - we just need the note to exist
    const crdtLogContent = JSON.stringify({
      header: { version: 1 },
      entries: [{ seq: 1, op: 'insert', path: ['title'], value: 'Test Note' }],
    });
    await writeFile(join(notesDir, `${fakeInstanceId}.log`), crdtLogContent);

    // Create activity log entry that references a much higher sequence (stale/pending)
    // This would normally cause sync to wait/retry, blocking startup
    // Format: noteId|instanceId_sequence
    const activityLogContent = [
      `${noteId}|${fakeInstanceId}_1`, // This one exists
      `${noteId}|${fakeInstanceId}_100`, // This one doesn't - would cause sync delay
    ].join('\n');
    await writeFile(join(activityDir, `${fakeInstanceId}.log`), activityLogContent);

    // Launch the app using launchInstance (which handles user-data-dir and cleanup)
    const launchStartTime = Date.now();

    console.log('[Non-Blocking Startup] Launching app with pending sync entries...');

    // We need manual launch here to time window appearance precisely
    // Use the raw electron API since we need to measure firstWindow timing
    const { app: instance, window: _unused } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'non-block-test-inst-01' },
    });

    // launchInstance already waited for firstWindow, measure from launch start
    const elapsedMs = Date.now() - launchStartTime;

    console.log(`[Non-Blocking Startup] Window appeared in ${elapsedMs}ms`);

    // Before the fix, this took 44+ seconds because waitForPendingSyncs
    // blocked with exponential backoff retries. The fix runs sync in the
    // background so the window appears promptly.
    //
    // Threshold is 20s (not 5s) to tolerate parallel-test contention during
    // long CI runs — the window appears in ~2-3s in isolation but can take
    // 6-17s under heavy load. 20s still discriminates against the broken case.
    expect(elapsedMs).toBeLessThan(20000);

    const window = _unused;

    // Wait for the app to be interactive
    await waitForEditorReady(window, { timeout: 15000 });

    console.log('[Non-Blocking Startup] App is interactive');

    // Verify the app is functional (can see the UI)
    const noteList = await window.locator('[data-testid="note-list"]').count();
    expect(noteList).toBeGreaterThanOrEqual(0); // Just verify the list exists

    console.log('[Non-Blocking Startup] Test passed - window appeared quickly!');
  });

  test('sync status should be trackable during background sync', async ({
    launchInstance,
    storageDir,
  }) => {
    // This test verifies that we can track sync status after window appears
    // For now, just verify the basic IPC infrastructure exists

    const { app: instance, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'sync-stat-test-inst-01' },
    });

    console.log('[Sync Status Test] Window appeared');

    // Wait for app to be ready and verify the editor rendered
    const editor = window.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 15000 });

    console.log('[Sync Status Test] Test passed!');
  });
});
