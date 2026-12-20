/**
 * E2E tests for ticket-slug autolink inside the comment composer (gh#130 Phase 4)
 *
 * CommentEditor.tsx is a standalone TipTap editor with no Yjs/Collaboration binding,
 * unlike the note/task editor, so TicketAutolinkExtension's undo-reconversion guard and
 * its Escape-vs-picker handling both needed dedicated coverage here rather than relying
 * on ticket-autolink.spec.ts's note-editor tests alone.
 */

import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { getFirstSdId } from './utils/sd-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page);
});

async function setupProject(page: Page) {
  const sdId = await getFirstSdId(page);
  const project = await page.evaluate(async (id) => {
    return window.electronAPI.project.create({
      sdId: id,
      name: 'Comment Autolink Test Project',
      slugPrefix: 'CAL',
    });
  }, sdId);
  return { sdId, projectId: project.id, projectSlugPrefix: project.slugPrefix };
}

async function cleanupNotesAndTasks(page: Page, sdId: string, projectId: string) {
  await page.evaluate(
    async ({ sdId: id, projectId: pid }) => {
      const notes = await window.electronAPI.note.list(id);
      for (const note of notes) {
        await window.electronAPI.note.delete(note.id);
      }
      const tasks = await window.electronAPI.task.listByProject(pid);
      for (const task of tasks) {
        await window.electronAPI.task.delete(task.id);
        await window.electronAPI.task.permanentDelete(task.id);
      }
    },
    { sdId, projectId }
  );
  await page.waitForTimeout(300);
}

/** Opens a fresh note and starts composing a new comment on a selection within it. */
async function openComposer(page: Page, noteText: string): Promise<void> {
  await page.click('button[title="Create note"]');
  const editor = page.locator('.ProseMirror').first();
  await expect(editor).toBeVisible({ timeout: 5000 });
  await editor.click();
  await page.keyboard.type(noteText);
  await page.keyboard.press('Meta+a');
  await page.keyboard.press('Meta+Alt+m');
  await composer(page).waitFor({ state: 'visible', timeout: 5000 });
}

const composer = (page: Page) => page.getByRole('textbox', { name: 'Edit comment' });

test.describe('Comment composer ticket autolink - Unique Match', () => {
  test('auto-converts a bare PROJECT-xyz slug typed in a comment when it uniquely matches a task', async ({
    page,
  }) => {
    const { sdId, projectId, projectSlugPrefix } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);

    const task = await page.evaluate(async (pid) => {
      return window.electronAPI.task.create({ projectId: pid, title: 'Comment Autolink Target' });
    }, projectId);
    const idPrefix = task.id.substring(0, 3);

    await openComposer(page, `comment-autolink-${Date.now()}`);
    await composer(page).click();
    await page.keyboard.type(`See ${projectSlugPrefix}-${idPrefix}`);

    // Unlike the note/task editor, CommentEditor has no live TaskLink node view - the
    // chip only renders once a comment is saved and displayed read-only (via
    // RichCommentContent's reuse of CommentContent's text tokenizer). While composing,
    // success means the bare slug became the [[T:id|title]] syntax as plain text.
    await expect(composer(page)).toContainText(`[[T:${task.id}|Comment Autolink Target]]`, {
      timeout: 5000,
    });

    await page.keyboard.type(' please');
    await expect(composer(page)).toContainText('See');
    await expect(composer(page)).toContainText('please');

    await page.getByRole('button', { name: 'Save' }).click();

    const savedChip = page.getByRole('button', { name: 'Task link: Comment Autolink Target' });
    await expect(savedChip).toBeVisible({ timeout: 5000 });
  });
});

test.describe('Comment composer ticket autolink - Ambiguous Match / Escape', () => {
  test('Escape closes the disambiguation picker without cancelling the comment', async ({
    page,
  }) => {
    test.setTimeout(90000); // the collision search can create several hundred tasks

    const { sdId, projectId, projectSlugPrefix } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);

    const collision = await page.evaluate(async (pid) => {
      const seen = new Map<string, { id: string; title: string }>();
      const MAX_TOTAL = 800;
      for (let total = 0; total < MAX_TOTAL; total++) {
        const task = await window.electronAPI.task.create({
          projectId: pid,
          title: `Collision Task ${total}`,
        });
        const prefix = task.id.substring(0, 3).toLowerCase();
        const existing = seen.get(prefix);
        if (existing) {
          return { prefix, taskA: existing, taskB: { id: task.id, title: task.title } };
        }
        seen.set(prefix, { id: task.id, title: task.title });
      }
      throw new Error(`No 3-char task-id-prefix collision found after ${MAX_TOTAL} tasks`);
    }, projectId);

    await openComposer(page, `comment-ambiguous-${Date.now()}`);
    await composer(page).click();
    await page.keyboard.type(`${projectSlugPrefix}-${collision.prefix}`);

    const picker = page.locator('[role="tooltip"], .MuiPaper-root');
    await expect(picker.getByText(collision.taskA.title, { exact: false })).toBeVisible({
      timeout: 5000,
    });

    await page.keyboard.press('Escape');

    // The picker is gone, but the composer itself (and the slug text typed into it) is
    // still there - Escape must not have fired the comment's own cancel handler.
    await expect(picker.getByText(collision.taskA.title, { exact: false })).not.toBeVisible();
    await expect(composer(page)).toBeVisible();
    await expect(composer(page)).toContainText(`${projectSlugPrefix}-${collision.prefix}`);

    // The composer still works normally afterwards.
    await page.keyboard.type(' still typing');
    await expect(composer(page)).toContainText('still typing');
  });
});
