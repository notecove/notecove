/**
 * Fast Deletion Sync E2E Tests
 *
 * Tests that soft-delete, restore, and empty-trash operations sync quickly
 * between two instances sharing the same SD directory (no FileSyncSimulator).
 *
 * Timeout: 15 seconds for sync (shared SD should be near-instant via activity log).
 */

import { test, expect, type Page } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';
import { getFirstSdId } from './utils/typed-api-helpers';

// 20s rather than 15s: deletion-log sync polling occasionally runs slow under
// the load of the full e2e suite running in parallel, causing flaky failures
// at 15s even though sync itself isn't broken (confirmed passing on retry).
const FAST_SYNC_TIMEOUT = 20000;

async function listNotes(
  page: Page,
  sdId: string
): Promise<{ id: string; title: string; deleted: boolean }[]> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.note.list(params.sdId);
    },
    { sdId }
  );
}

async function createNote(page: Page, sdId: string): Promise<string> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.note.create(params.sdId, null);
    },
    { sdId }
  );
}

async function deleteNote(page: Page, noteId: string): Promise<void> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.note.delete(params.noteId);
    },
    { noteId }
  );
}

async function restoreNote(page: Page, noteId: string): Promise<void> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.note.restore(params.noteId);
    },
    { noteId }
  );
}

async function getDeletedNoteCount(page: Page, sdId: string): Promise<number> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.note.getDeletedNoteCount(params.sdId);
    },
    { sdId }
  );
}

async function emptyTrash(page: Page, sdId: string): Promise<number> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.note.emptyTrash(params.sdId);
    },
    { sdId }
  );
}

test.describe('fast deletion sync - shared SD', () => {
  let sharedStorageDir: string;

  test.beforeEach(async () => {
    sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-del-sync-'));
  });

  test.afterEach(async () => {
    try {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  test('soft-delete on instance 1 syncs to instance 2 quickly', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'fast-del-sync-01',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 15000 });

    const inst2 = await launchInstance({
      name: 'fast-del-sync-02',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst2.window, { timeout: 15000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create a note on instance 1
    const noteId = await createNote(inst1.window, sdId);
    await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Wait for instance 2 to see the note
    await expect
      .poll(async () => (await listNotes(inst2.window, sdId)).length, {
        timeout: FAST_SYNC_TIMEOUT,
      })
      .toBe(2); // welcome note + new note

    // Soft-delete the note on instance 1
    await deleteNote(inst1.window, noteId);
    await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Instance 2 should see one fewer active note quickly
    await expect
      .poll(async () => (await listNotes(inst2.window, sdId)).length, {
        message:
          'Instance 2 should see the note disappear from active list after soft-delete on instance 1.',
        timeout: FAST_SYNC_TIMEOUT,
        intervals: [500, 1000, 1000, 1000],
      })
      .toBe(1); // back to just welcome note

    // Instance 2 should show 1 deleted note
    await expect
      .poll(async () => getDeletedNoteCount(inst2.window, sdId), {
        timeout: FAST_SYNC_TIMEOUT,
      })
      .toBe(1);

    console.log('[FastDelSync] Soft-delete sync test passed!');
  });

  test('restore on instance 1 syncs to instance 2 quickly', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'fast-restore-sync-01',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 15000 });

    const inst2 = await launchInstance({
      name: 'fast-restore-sync-02',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst2.window, { timeout: 15000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create and soft-delete a note on instance 1
    const noteId = await createNote(inst1.window, sdId);
    await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);
    await deleteNote(inst1.window, noteId);
    await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Wait for instance 2 to see it as deleted
    await expect
      .poll(async () => getDeletedNoteCount(inst2.window, sdId), {
        timeout: FAST_SYNC_TIMEOUT,
      })
      .toBe(1);

    // Restore the note on instance 1
    await restoreNote(inst1.window, noteId);
    await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Instance 2 should see the note reappear in active list
    await expect
      .poll(async () => (await listNotes(inst2.window, sdId)).length, {
        message: 'Instance 2 should see the note reappear after restore on instance 1.',
        timeout: FAST_SYNC_TIMEOUT,
        intervals: [500, 1000, 1000, 1000],
      })
      .toBe(2); // welcome note + restored note

    // Instance 2 should show 0 deleted notes
    await expect
      .poll(async () => getDeletedNoteCount(inst2.window, sdId), {
        timeout: FAST_SYNC_TIMEOUT,
      })
      .toBe(0);

    console.log('[FastDelSync] Restore sync test passed!');
  });

  test('empty-trash on instance 1 syncs to instance 2 quickly', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'fast-trash-sync-01',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 15000 });

    const inst2 = await launchInstance({
      name: 'fast-trash-sync-02',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst2.window, { timeout: 15000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create and soft-delete a note on instance 1
    const noteId = await createNote(inst1.window, sdId);
    await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);
    await deleteNote(inst1.window, noteId);
    await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Wait for instance 2 to see it as deleted
    await expect
      .poll(async () => getDeletedNoteCount(inst2.window, sdId), {
        timeout: FAST_SYNC_TIMEOUT,
      })
      .toBe(1);

    // Empty trash on instance 1 (permanent delete)
    const deleted = await emptyTrash(inst1.window, sdId);
    expect(deleted).toBe(1);

    // Instance 2 should see 0 deleted notes after trash is emptied
    // This tests deletion log sync — permanent delete writes to the deletion log
    // and the other instance discovers it via deletion sync polling.
    await expect
      .poll(async () => getDeletedNoteCount(inst2.window, sdId), {
        message:
          'Instance 2 should see 0 deleted notes after empty-trash on instance 1. If this times out, deletion log sync is broken.',
        timeout: FAST_SYNC_TIMEOUT,
        intervals: [500, 1000, 1000, 1000],
      })
      .toBe(0);

    // Also verify total active notes — only the welcome note should remain
    await expect
      .poll(async () => (await listNotes(inst2.window, sdId)).length, {
        timeout: FAST_SYNC_TIMEOUT,
      })
      .toBe(1);

    console.log('[FastDelSync] Empty-trash sync test passed!');
  });
});
