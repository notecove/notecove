/**
 * E2E test: Kanban comment-count badge live-updates across instances (GH #122, Step 6)
 *
 * Step 3's `kanban-comment-count-live-update.spec.ts` covers the local-IPC origin
 * (single instance, `electronAPI.comment.addThread`) and Step 4's unit test covers the
 * CLI-server origin — neither exercises real cross-instance CRDT sync. This test is the
 * only one that drives the CRDT-remote-sync origin end-to-end: a comment thread added on
 * one Electron instance must make the *other* instance's already-open Kanban board badge
 * live-update, via real activity-log sync + `reloadItem` + `notifyTaskCommentCountChanged`
 * (see `sd-watcher-callbacks.ts`), without instance B reloading its board.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { getFirstSdId, createProject, createTask, listTasks } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

interface CommentApi {
  electronAPI: {
    folder: { list: (sdId: string) => Promise<{ id: string; name: string }[]> };
    comment: {
      addThread: (
        noteId: string,
        thread: Record<string, unknown>
      ) => Promise<{ success: boolean; threadId?: string; error?: string }>;
    };
  };
}

async function getWorkFolderId(page: Page, sdId: string): Promise<string | undefined> {
  return page.evaluate(async (sdId) => {
    const api = (window as unknown as CommentApi).electronAPI;
    const folders = await api.folder.list(sdId);
    return folders.find((f) => f.name === 'Work')?.id;
  }, sdId);
}

/** Adds a comment thread once the task is open (the task doc must be loaded to accept comments). */
async function addThread(page: Page, taskId: string): Promise<string> {
  return page.evaluate(async (taskId) => {
    const api = (window as unknown as CommentApi).electronAPI;
    const now = Date.now();
    const result = await api.comment.addThread(taskId, {
      noteId: taskId,
      anchorStart: new Uint8Array(0),
      anchorEnd: new Uint8Array(0),
      originalText: '',
      authorId: 'other-user',
      authorName: 'Other User',
      authorHandle: '@other',
      content: 'Cross-instance live update test comment',
      created: now,
      modified: now,
      resolved: false,
    });
    if (!result.success || !result.threadId) {
      throw new Error(`addThread failed: ${result.error ?? 'unknown'}`);
    }
    return result.threadId;
  }, taskId);
}

async function selectProject(
  page: Page,
  electronApp: ElectronApplication,
  projectName: string
): Promise<Page> {
  const projectItem = page.locator(`text=${projectName}`).first();
  await expect(projectItem).toBeVisible({ timeout: 10000 });
  await projectItem.click();

  await expect.poll(() => electronApp.windows().length, { timeout: 10000 }).toBeGreaterThan(1);
  const windows = electronApp.windows();
  const projectWindow = windows[windows.length - 1]!;
  await projectWindow.waitForLoadState('domcontentloaded');
  return projectWindow;
}

test.describe('Kanban comment-count live update across instances (GH #122)', () => {
  test.setTimeout(300000); // 5 minutes for cross-instance tests

  test('comment added on instance A live-updates the badge on instance B without a board reload', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-comment-count-multi-'));
    try {
      const instA = await launchInstance({ name: 'comment-count-a', storageDir: sharedStorageDir });
      const instB = await launchInstance({ name: 'comment-count-b', storageDir: sharedStorageDir });
      await waitForEditorReady(instA.window);
      await waitForEditorReady(instB.window);

      const windowA = instA.window;
      const windowB = instB.window;

      const sdId = await getFirstSdId(windowA);
      const workFolderId = await getWorkFolderId(windowA, sdId);
      const projectName = `Comment Multi Sync ${Date.now()}`;
      const project = await createProject(windowA, sdId, projectName, 'cms', workFolderId);
      const task = await createTask(windowA, project.id, 'Multi-instance comment task');

      // Wait for the project + task to sync to instance B before opening its board.
      await expect(async () => {
        const tasksOnB = await listTasks(windowB, project.id);
        expect(tasksOnB.find((t) => t.id === task.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      // Open instance B's project window FIRST and leave it open — the badge must
      // live-update on this already-mounted board, with no reload in between.
      const projectWindowB = await selectProject(windowB, instB.app, projectName);
      const cardOnB = projectWindowB.locator(`[data-testid="task-card-${task.id}"]`);
      await expect(cardOnB).toBeVisible({ timeout: 10000 });
      await expect(cardOnB.getByLabel(/comment/i)).toHaveCount(0);

      // On instance A, open the task (loads its CRDT doc) and add a comment thread.
      const projectWindowA = await selectProject(windowA, instA.app, projectName);
      const cardOnA = projectWindowA.locator(`[data-testid="task-card-${task.id}"]`);
      await expect(cardOnA).toBeVisible({ timeout: 10000 });
      await cardOnA.click();
      await expect(projectWindowA.locator('[data-testid="task-detail-panel"]')).toBeVisible({
        timeout: 10000,
      });
      await addThread(projectWindowA, task.id);

      // Instance B's already-open board must live-update via real cross-instance
      // CRDT/activity-log sync — no manual refresh or reload performed here. Cross-instance
      // sync has two tiers (see SDWatcherManager.initPollingGroup): a fast path via the
      // activity-log file watcher (near-instant when it fires), and a polling-group
      // fallback that *guarantees* detection only within fastPathMaxDelayMs (60s by
      // default). This must tolerate the full 60s fallback window plus follow-on
      // processing/broadcast/render time.
      await expect(cardOnB.getByLabel('1 comment')).toBeVisible({ timeout: 70000 });
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
