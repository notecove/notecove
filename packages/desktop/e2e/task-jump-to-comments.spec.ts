/**
 * E2E tests: jump-to-comments chip and scroll-to-top button (GH #98, GH #105)
 *
 * Task detail is a single scroll container (description editor, relationships,
 * then comments inline at the bottom) with no side panel to escape to, unlike
 * notes. These verify the comment-count chip scrolls down to the comments
 * section, and the floating scroll-to-top button appears once scrolled past
 * the metadata block (state/type pulldowns) and scrolls back up.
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

/** Adds a comment thread once the task is open (the task doc must be loaded to accept comments) */
async function addThread(page: Page, taskId: string, content: string): Promise<void> {
  await page.evaluate(
    async ({ taskId, content }) => {
      const now = Date.now();
      const result = await (window as unknown as CommentApi).electronAPI.comment.addThread(taskId, {
        noteId: taskId,
        anchorStart: new Uint8Array(0),
        anchorEnd: new Uint8Array(0),
        originalText: '',
        authorId: 'other-user',
        authorName: 'Other User',
        authorHandle: '@other',
        content,
        created: now,
        modified: now,
        resolved: false,
      });
      if (!result.success) {
        throw new Error(`addThread failed: ${result.error ?? 'unknown'}`);
      }
    },
    { taskId, content }
  );
}

async function openTask(page: Page, taskId: string): Promise<void> {
  const card = page.locator(`[data-testid="task-card-${taskId}"]`);
  await card.waitFor({ state: 'visible', timeout: 15000 });
  await card.click();
  await expect(page.locator('[data-testid="task-detail-panel"]')).toBeVisible({ timeout: 10000 });
}

const COMMENT_COUNT = 20;

test.describe('Jump to comments and scroll to top (GH #98)', () => {
  test('clicking the comment-count chip scrolls down to the comments section', async ({ page }) => {
    const taskId = await createTask(page, 'Jump To Comments Task', 'jtc');
    await openTask(page, taskId);

    for (let i = 0; i < COMMENT_COUNT; i++) {
      await addThread(page, taskId, `Comment number ${i}`);
    }

    const detail = page.locator('[data-testid="task-detail-panel"]');
    await expect(detail.getByText(`Comment number ${COMMENT_COUNT - 1}`)).toBeVisible({
      timeout: 10000,
    });

    const scrollContainer = page.locator('[data-testid="task-detail-scroll-container"]');
    await scrollContainer.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(async () => {
      expect(await scrollContainer.evaluate((el) => el.scrollTop)).toBe(0);
    }).toPass({ timeout: 10000 });

    await detail.getByLabel(`${COMMENT_COUNT} comments, jump to comments`).click();

    await expect(async () => {
      const scrollTop = await scrollContainer.evaluate((el) => el.scrollTop);
      expect(scrollTop).toBeGreaterThan(0);
    }).toPass({ timeout: 10000 });
  });

  test('the scroll-to-top button appears after scrolling past the metadata block, and scrolls back to the top', async ({
    page,
  }) => {
    const taskId = await createTask(page, 'Scroll To Top Task', 'stt');
    await openTask(page, taskId);

    for (let i = 0; i < COMMENT_COUNT; i++) {
      await addThread(page, taskId, `Comment number ${i}`);
    }

    const detail = page.locator('[data-testid="task-detail-panel"]');
    await expect(detail.getByText(`Comment number ${COMMENT_COUNT - 1}`)).toBeVisible({
      timeout: 10000,
    });

    const scrollContainer = page.locator('[data-testid="task-detail-scroll-container"]');
    const scrollToTopButton = detail.getByLabel('Scroll to top');

    await expect(scrollToTopButton).not.toBeVisible();

    await scrollContainer.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });

    await expect(scrollToTopButton).toBeVisible({ timeout: 10000 });

    await scrollToTopButton.click();

    await expect(async () => {
      const scrollTop = await scrollContainer.evaluate((el) => el.scrollTop);
      expect(scrollTop).toBe(0);
    }).toPass({ timeout: 10000 });

    await expect(scrollToTopButton).not.toBeVisible();
  });
});
