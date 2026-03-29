/**
 * Fast Creation Sync E2E Tests
 *
 * Tests that newly created objects appear on a second instance QUICKLY
 * when both instances share the same SD directory (no FileSyncSimulator).
 *
 * These tests verify the activity log path for creation — the fast lane.
 * If creation doesn't write an activity log entry, these tests will fail
 * because file watching alone is unreliable and slow.
 *
 * Timeout: 15 seconds for sync (shared SD should be near-instant via activity log).
 * If these tests need 30-60s, the activity log path is broken.
 */

import { test, expect, type Page } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';
import { getFirstSdId } from './utils/typed-api-helpers';

/**
 * Max time to wait for a newly created item to appear on the second instance.
 * Shared SD with activity log should be well under this. If we're hitting this
 * timeout, the activity log fast path is broken and sync is falling back to
 * file watching or polling.
 */
const FAST_SYNC_TIMEOUT = 15000;

/** List non-deleted notes for an SD via the actual IPC API */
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

/** List non-deleted tasks via the actual IPC API */
async function listTasks(page: Page): Promise<{ id: string; title: string }[]> {
  return page.evaluate(async () => {
    return window.electronAPI.task.list({});
  });
}

/** List projects for an SD via the actual IPC API */
async function listProjectsForSd(
  page: Page,
  sdId: string
): Promise<{ id: string; name: string }[]> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.project.listBySd(params.sdId);
    },
    { sdId }
  );
}

/** Create a project via IPC API */
async function createProject(page: Page, sdId: string, name: string): Promise<{ id: string }> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.project.create({
        sdId: params.sdId,
        name: params.name,
        slugPrefix: params.name.toUpperCase().slice(0, 4),
      });
    },
    { sdId, name }
  );
}

/** Create a note via IPC API */
async function createNote(page: Page, sdId: string): Promise<string> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.note.create(params.sdId, null);
    },
    { sdId }
  );
}

/** Create a task via IPC API */
async function createTask(page: Page, projectId: string, title: string): Promise<{ id: string }> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.task.create({
        projectId: params.projectId,
        title: params.title,
      });
    },
    { projectId, title }
  );
}

test.describe('fast creation sync - shared SD', () => {
  let sharedStorageDir: string;

  test.beforeEach(async () => {
    sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-fast-sync-'));
  });

  test.afterEach(async () => {
    try {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  test('note created on instance 1 appears on instance 2 quickly', async ({ launchInstance }) => {
    // Launch both instances sharing the same SD
    const inst1 = await launchInstance({
      name: 'fast-note-sync-01',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 15000 });

    const inst2 = await launchInstance({
      name: 'fast-note-sync-02',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst2.window, { timeout: 15000 });

    // Get SD ID from instance 1
    const sdId = await getFirstSdId(inst1.window);

    // Count initial notes on instance 2
    const initialNotes = await listNotes(inst2.window, sdId);
    const initialCount = initialNotes.length;
    console.log(`[FastSync] Instance 2 initial note count: ${initialCount}`);

    // Create a note on instance 1 via IPC API
    const noteId = await createNote(inst1.window, sdId);
    expect(noteId).toBeTruthy();
    console.log(`[FastSync] Created note ${noteId} on instance 1`);

    // Wait for the debounce save to flush CRDT to disk
    await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // THE KEY ASSERTION: instance 2 should see the new note quickly
    // Poll via IPC rather than UI to isolate sync from rendering
    await expect
      .poll(
        async () => {
          const notes = await listNotes(inst2.window, sdId);
          return notes.length;
        },
        {
          message: `Instance 2 should see ${initialCount + 1} notes (was ${initialCount}). If this times out, the activity log fast path for note creation is broken.`,
          timeout: FAST_SYNC_TIMEOUT,
          intervals: [500, 1000, 1000, 1000],
        }
      )
      .toBe(initialCount + 1);

    console.log('[FastSync] Note creation sync test passed!');
  });

  test('task created on instance 1 appears on instance 2 quickly', async ({ launchInstance }) => {
    // Launch both instances sharing the same SD
    const inst1 = await launchInstance({
      name: 'fast-task-sync-01',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 15000 });

    const inst2 = await launchInstance({
      name: 'fast-task-sync-02',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst2.window, { timeout: 15000 });

    // Get SD ID from instance 1
    const sdId = await getFirstSdId(inst1.window);

    // Create a project first (fresh SD has none)
    const project = await createProject(inst1.window, sdId, 'TestProject');
    expect(project.id).toBeTruthy();
    console.log(`[FastSync] Created project ${project.id} on instance 1`);

    // Wait for project sync to instance 2
    await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);
    await expect
      .poll(
        async () => {
          const projects = await listProjectsForSd(inst2.window, sdId);
          return projects.length;
        },
        {
          message: 'Instance 2 should see the project',
          timeout: FAST_SYNC_TIMEOUT,
        }
      )
      .toBeGreaterThan(0);

    // Count initial tasks on instance 2
    const initialTasks = await listTasks(inst2.window);
    const initialCount = initialTasks.length;
    console.log(`[FastSync] Instance 2 initial task count: ${initialCount}`);

    // Create a task on instance 1 via IPC API
    const testTitle = `Fast sync task ${Date.now()}`;
    const task = await createTask(inst1.window, project.id, testTitle);
    expect(task.id).toBeTruthy();
    console.log(`[FastSync] Created task ${task.id} on instance 1`);

    // Wait for the debounce save to flush CRDT to disk
    await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // THE KEY ASSERTION: instance 2 should see the new task quickly
    await expect
      .poll(
        async () => {
          const tasks = await listTasks(inst2.window);
          return tasks.length;
        },
        {
          message: `Instance 2 should see ${initialCount + 1} tasks (was ${initialCount}). If this times out, the activity log fast path for task creation is broken.`,
          timeout: FAST_SYNC_TIMEOUT,
          intervals: [500, 1000, 1000, 1000],
        }
      )
      .toBe(initialCount + 1);

    console.log('[FastSync] Task creation sync test passed!');
  });
});
