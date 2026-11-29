/**
 * E2E tests for gh#106 / Phase 4: images dropped into a comment on a task or a
 * note must be stored as a real, disk-backed attachment of that task/note
 * (unanchored, since comment contentJson isn't scanned by the content-anchoring
 * pass) — not in the legacy global image store that CommentEditor currently
 * uses regardless of parent item type.
 */

import { test, expect } from './fixtures';
import { join, resolve } from 'path';
import { mkdtempSync, rmSync, mkdirSync } from 'fs';
import fs from 'fs/promises';
import { tmpdir } from 'os';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { getFirstSdId, createProject, createTask } from './cross-machine-sync-helpers';
import {
  createTestImageFile,
  dropImageToElement,
  selectTaskInMainWindow,
} from './utils/image-drop-test-helpers';
import { runCLIJSON, initCLI } from './utils/cli-test-helpers';

const cliPath = resolve(__dirname, '..', '..', 'cli', 'dist', 'index.js');

let testCwd: string;
let testImageDir: string;

test.beforeEach(async ({ page }) => {
  testCwd = mkdtempSync(join(tmpdir(), 'notecove-comment-attach-cwd-'));
  testImageDir = join(testCwd, 'test-images');
  mkdirSync(testImageDir, { recursive: true });

  await page.waitForSelector('body', { timeout: 10000 });
  await waitForEditorReady(page, { timeout: 15000 });
  // CLI server needs extra time to bind its socket after the UI loads
  await page.waitForTimeout(3000);
});

test.afterEach(async () => {
  try {
    rmSync(testCwd, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E] Failed to clean up test directories:', err);
  }
});

/** Find the most recently modified note (works right after creating/editing exactly one). */
function findNoteId(): string {
  const notes = runCLIJSON(cliPath, testCwd, 'note list');
  const list = Array.isArray(notes) ? notes : (notes.notes ?? []);
  if (list.length === 0) throw new Error(`no notes: ${JSON.stringify(notes).slice(0, 300)}`);
  return list[0].id;
}

// ── Tests ──────────────────────────────────────────────────────────────────────

test.describe('Comment image attachment storage routing (gh#106)', () => {
  test('dropping an image into a new task comment stores it as an unanchored task attachment', async ({
    page,
    electronApp,
  }) => {
    await initCLI(electronApp, cliPath, testCwd);

    const sdId = await getFirstSdId(page);
    const project = await createProject(page, sdId, 'Comment Attach Routing Project', 'cmar');
    const task = await createTask(page, project.id, 'Task For Comment Image Attachment');

    await selectTaskInMainWindow(page, task.title);

    const composerSelector = '#right-panel [aria-label="Add a comment"]';
    const composer = page.locator(composerSelector);
    await expect(composer).toBeVisible({ timeout: 5000 });
    await composer.click();
    await page.keyboard.type('Comment with an attached image');

    const imagePath = await createTestImageFile(
      electronApp,
      testImageDir,
      'task-comment-image.png'
    );
    const imageData = await fs.readFile(imagePath);
    await dropImageToElement(page, composerSelector, imagePath, imageData);

    await expect(composer.locator('.notecove-image')).toBeAttached({ timeout: 5000 });

    await page.locator('#right-panel').getByRole('button', { name: 'Comment' }).click();
    await expect(page.locator('#right-panel').getByText(/Discussion \(1\)/)).toBeVisible({
      timeout: 5000,
    });

    const result = runCLIJSON(cliPath, testCwd, `task attachments ${task.id}`);
    expect(result.attachments.length).toBe(1);
    expect(result.attachments[0].anchored).toBe(false);
    expect(result.attachments[0].mimeType).toMatch(/^image\//);
  });

  test('dropping an image into a new note comment stores it as an unanchored note attachment', async ({
    page,
    electronApp,
  }) => {
    await initCLI(electronApp, cliPath, testCwd);

    const marker = `noteCommentAttach${Date.now()}`;
    const editor = page.locator('.ProseMirror').first();
    await editor.click();
    await page.keyboard.type(marker);
    await page.keyboard.press('Meta+a');
    // Opens a new comment thread in edit mode (Cmd+Alt+M)
    await page.keyboard.press('Meta+Alt+m');

    const composerSelector = '[aria-label="Edit comment"]';
    const composer = page.getByRole('textbox', { name: 'Edit comment' });
    await composer.waitFor({ state: 'visible', timeout: 5000 });
    await composer.click();
    await page.keyboard.type('Comment with an attached image');

    const imagePath = await createTestImageFile(
      electronApp,
      testImageDir,
      'note-comment-image.png'
    );
    const imageData = await fs.readFile(imagePath);
    await dropImageToElement(page, composerSelector, imagePath, imageData);

    await expect(composer.locator('.notecove-image')).toBeAttached({ timeout: 5000 });

    await page.locator('button:has-text("Save")').first().click();
    await expect(
      page.locator('[data-testid="comment-thread"]').filter({ hasText: 'attached image' })
    ).toBeVisible({ timeout: 5000 });

    const noteId = findNoteId();
    const result = runCLIJSON(cliPath, testCwd, `note attachments ${noteId}`);
    expect(result.attachments.length).toBe(1);
    expect(result.attachments[0].anchored).toBe(false);
    expect(result.attachments[0].mimeType).toMatch(/^image\//);
  });
});
