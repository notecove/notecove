/**
 * E2E test: Kanban/Task List comment-count badge live update (GH #122)
 *
 * The task card's comment-count badge is driven by `TaskCache.commentCount`, a live
 * SQL subquery over `comment_threads` — it's only ever correct at the moment a task
 * row is refetched. Before this fix, no comment mutation broadcast a `task:updated`
 * event, so `useProjectTasks` (which feeds both the Kanban board and Task List view)
 * never refetched and the badge went stale until the board reloaded.
 *
 * This drives the local-IPC origin directly via `electronAPI.comment.addThread` /
 * `deleteThread` (the same path `comment:addThread` / `comment:deleteThread` IPC
 * handlers take) rather than the CLI — the CLI server origin isn't wired until a
 * later step in this feature's plan, so exercising it here would test the wrong
 * thing out of order. See ADR/integration/event-naming-convention.md for why this
 * reuses the existing colon-syntax `task:updated` channel instead of a new one.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

interface CommentLiveUpdateApi {
  electronAPI: {
    sd: { list: () => Promise<{ id: string }[]> };
    folder: { list: (sdId: string) => Promise<{ id: string; name: string }[]> };
    project: {
      create: (input: {
        name: string;
        slugPrefix: string;
        sdId: string;
        defaultFolderId?: string;
      }) => Promise<{ id: string }>;
    };
    task: {
      create: (input: { projectId: string; title: string }) => Promise<{ id: string }>;
    };
    comment: {
      addThread: (
        noteId: string,
        thread: Record<string, unknown>
      ) => Promise<{ success: boolean; threadId?: string; error?: string }>;
      deleteThread: (
        noteId: string,
        threadId: string
      ) => Promise<{ success: boolean; error?: string }>;
    };
  };
}

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page, { timeout: 15000 });
});

async function createProjectWithTask(
  page: Page,
  name: string,
  slugPrefix: string
): Promise<{ taskId: string }> {
  return page.evaluate(
    async ({ name, slugPrefix }) => {
      const api = (window as unknown as CommentLiveUpdateApi).electronAPI;
      const sdId = (await api.sd.list())[0]?.id ?? '';
      const folders = await api.folder.list(sdId);
      const workFolder = folders.find((f) => f.name === 'Work');
      const project = await api.project.create({
        name,
        slugPrefix,
        sdId,
        defaultFolderId: workFolder?.id,
      });
      const task = await api.task.create({ projectId: project.id, title: `${name} task` });
      return { taskId: task.id };
    },
    { name, slugPrefix }
  );
}

/** Adds a comment thread once the task is open (the task doc must be loaded to accept comments). */
async function addThread(page: Page, taskId: string): Promise<string> {
  return page.evaluate(async (taskId) => {
    const api = (window as unknown as CommentLiveUpdateApi).electronAPI;
    const now = Date.now();
    const result = await api.comment.addThread(taskId, {
      noteId: taskId,
      anchorStart: new Uint8Array(0),
      anchorEnd: new Uint8Array(0),
      originalText: '',
      authorId: 'other-user',
      authorName: 'Other User',
      authorHandle: '@other',
      content: 'Live update test comment',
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

async function deleteThread(page: Page, taskId: string, threadId: string): Promise<void> {
  await page.evaluate(
    async ({ taskId, threadId }) => {
      const api = (window as unknown as CommentLiveUpdateApi).electronAPI;
      const result = await api.comment.deleteThread(taskId, threadId);
      if (!result.success) {
        throw new Error(`deleteThread failed: ${result.error ?? 'unknown'}`);
      }
    },
    { taskId, threadId }
  );
}

async function selectProject(
  page: Page,
  electronApp: ElectronApplication,
  projectName: string
): Promise<Page> {
  const projectItem = page.locator(`text=${projectName}`).first();
  await expect(projectItem).toBeVisible({ timeout: 5000 });
  await projectItem.click();

  await expect.poll(() => electronApp.windows().length, { timeout: 10000 }).toBeGreaterThan(1);
  const windows = electronApp.windows();
  const projectWindow = windows[windows.length - 1]!;
  await projectWindow.waitForLoadState('domcontentloaded');
  return projectWindow;
}

test.describe('Kanban/Task List comment-count live update (GH #122)', () => {
  test('badge appears and disappears live in both Kanban and Task List views', async ({
    page,
    electronApp,
  }) => {
    const projectName = `Comment Live Update ${Date.now()}`;
    const { taskId } = await createProjectWithTask(page, projectName, 'clu');

    const projectWindow = await selectProject(page, electronApp, projectName);

    const card = projectWindow.locator(`[data-testid="task-card-${taskId}"]`);
    await expect(card).toBeVisible({ timeout: 10000 });

    // Select the task so its CRDT doc loads (addThread requires the note doc loaded).
    // The Kanban board stays mounted and visible alongside the detail panel.
    await card.click();
    await expect(projectWindow.locator('[data-testid="task-detail-panel"]')).toBeVisible({
      timeout: 10000,
    });

    await expect(card.getByLabel(/comment/i)).toHaveCount(0);

    const threadId = await addThread(projectWindow, taskId);

    // Badge appears live in Kanban, without a board reload.
    await expect(card.getByLabel('1 comment')).toBeVisible({ timeout: 10000 });

    await deleteThread(projectWindow, taskId, threadId);

    // Badge disappears live.
    await expect(card.getByLabel(/comment/i)).toHaveCount(0);

    // Switch to Task List view and repeat the same assertions there.
    await projectWindow.getByLabel('Toggle view mode').click();
    const listCard = projectWindow.locator('[data-testid="task-card"]').first();
    await expect(listCard).toBeVisible({ timeout: 10000 });
    await expect(listCard.getByLabel(/comment/i)).toHaveCount(0);

    const secondThreadId = await addThread(projectWindow, taskId);
    await expect(listCard.getByLabel('1 comment')).toBeVisible({ timeout: 10000 });

    await deleteThread(projectWindow, taskId, secondThreadId);
    await expect(listCard.getByLabel(/comment/i)).toHaveCount(0);
  });
});
