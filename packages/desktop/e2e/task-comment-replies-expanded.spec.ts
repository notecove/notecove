/**
 * E2E tests: task comment replies stay expanded (GH #45)
 *
 * Replying to a task comment, or receiving a reply from elsewhere (sync / CLI),
 * must show the reply without the user clicking the "N replies" toggle —
 * otherwise the comment looks like it was eaten.
 */

import { test, expect, type Page } from './fixtures';

test.describe.configure({ mode: 'serial' });

interface CommentApi {
  electronAPI: {
    sd: { list: () => Promise<{ id: string }[]> };
    project: {
      create: (input: {
        name: string;
        slugPrefix: string;
        sdId: string;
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
      addReply: (
        noteId: string,
        threadId: string,
        reply: Record<string, unknown>
      ) => Promise<{ success: boolean; replyId?: string }>;
    };
  };
}

async function createTask(page: Page, title: string, slugPrefix: string): Promise<string> {
  return page.evaluate(
    async ({ title, slugPrefix }) => {
      const api = (window as unknown as CommentApi).electronAPI;
      const sdId = (await api.sd.list())[0]?.id ?? '';
      const project = await api.project.create({ name: `${title} project`, slugPrefix, sdId });
      const task = await api.task.create({ projectId: project.id, title });
      return task.id;
    },
    { title, slugPrefix }
  );
}

/** Adds the comment once the task is open (the task doc must be loaded to accept comments) */
async function addThread(page: Page, taskId: string): Promise<string> {
  return page.evaluate(async (taskId) => {
    const now = Date.now();
    const result = await (window as unknown as CommentApi).electronAPI.comment.addThread(taskId, {
      noteId: taskId,
      anchorStart: new Uint8Array(0),
      anchorEnd: new Uint8Array(0),
      originalText: '',
      authorId: 'other-user',
      authorName: 'Other User',
      authorHandle: '@other',
      content: 'Original comment',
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

async function openTask(page: Page, taskId: string): Promise<void> {
  const card = page.locator(`[data-testid="task-card-${taskId}"]`);
  await card.waitFor({ state: 'visible', timeout: 15000 });
  await card.click();
  await expect(page.locator('[data-testid="task-detail-panel"]')).toBeVisible({ timeout: 10000 });
}

test.describe('Task comment replies stay expanded', () => {
  test('a reply the user submits is visible without opening the replies toggle', async ({
    page,
  }) => {
    const title = 'Reply Expand UI Task';
    const taskId = await createTask(page, title, 'rxu');
    await openTask(page, taskId);
    await addThread(page, taskId);

    const detail = page.locator('[data-testid="task-detail-panel"]');
    await expect(detail.getByText('Original comment')).toBeVisible({ timeout: 10000 });

    await detail.getByRole('button', { name: 'Reply', exact: true }).click();
    await detail.getByRole('textbox', { name: 'Reply' }).fill('My visible reply');
    await detail.getByRole('button', { name: 'Reply', exact: true }).click();

    await expect(detail.getByText('My visible reply')).toBeVisible({ timeout: 10000 });
  });

  test('a reply arriving from elsewhere re-expands a collapsed thread', async ({ page }) => {
    const title = 'Reply Expand Remote Task';
    const taskId = await createTask(page, title, 'rxr');
    const addReply = (content: string) =>
      page.evaluate(
        async ({ taskId, threadId, content }) => {
          const now = Date.now();
          await (window as unknown as CommentApi).electronAPI.comment.addReply(taskId, threadId, {
            threadId,
            authorId: 'other-user',
            authorName: 'Other User',
            authorHandle: '@other',
            content,
            created: now,
            modified: now,
          });
        },
        { taskId, threadId, content }
      );

    await openTask(page, taskId);
    const threadId = await addThread(page, taskId);
    const detail = page.locator('[data-testid="task-detail-panel"]');
    await expect(detail.getByText('Original comment')).toBeVisible({ timeout: 10000 });

    // First reply arrives: expanded automatically; then the user collapses it
    await addReply('First remote reply');
    await expect(detail.getByText('First remote reply')).toBeVisible({ timeout: 10000 });
    await detail.getByText(/1 reply/).click();
    await expect(detail.getByText('First remote reply')).toBeHidden();

    // Second reply arrives: thread re-expands
    await addReply('Second remote reply');
    await expect(detail.getByText('Second remote reply')).toBeVisible({ timeout: 10000 });
  });
});
