/**
 * E2E tests for gh#106 / Phase 4.4: a comment containing ONLY an image (no
 * text) is saved correctly, but TaskCommentsSection.tsx and CommentPanel.tsx's
 * read view only mount <RichCommentContent> when commentPlainText(thread) is
 * truthy. An image-only comment's plain text is '', so the image silently
 * vanishes behind a "No comment text" placeholder even though it was saved.
 */

import { test, expect } from './fixtures';
import fs from 'fs/promises';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { getFirstSdId, createProject, createTask } from './cross-machine-sync-helpers';
import {
  createTestImageFile,
  dropImageToElement,
  selectTaskInMainWindow,
} from './utils/image-drop-test-helpers';

let testImageDir: string;

test.beforeEach(async ({ page }) => {
  testImageDir = mkdtempSync(join(tmpdir(), 'notecove-comment-image-only-'));
  await page.waitForSelector('body', { timeout: 10000 });
  await waitForEditorReady(page, { timeout: 15000 });
});

test.afterEach(async () => {
  try {
    rmSync(testImageDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E] Failed to clean up test directories:', err);
  }
});

test.describe('Image-only comments render after save (gh#106)', () => {
  test('an image-only task comment shows the image in the read view, not "No comment text"', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getFirstSdId(page);
    const project = await createProject(page, sdId, 'Image-Only Comment Project', 'ioc');
    const task = await createTask(page, project.id, 'Task For Image-Only Comment');

    await selectTaskInMainWindow(page, task.title);

    const composerSelector = '#right-panel [aria-label="Add a comment"]';
    const composer = page.locator(composerSelector);
    await expect(composer).toBeVisible({ timeout: 5000 });
    await composer.click();

    const imagePath = await createTestImageFile(electronApp, testImageDir, 'task-image-only.png');
    const imageData = await fs.readFile(imagePath);
    await dropImageToElement(page, composerSelector, imagePath, imageData);

    await expect(composer.locator('.notecove-image')).toBeAttached({ timeout: 5000 });

    await page.locator('#right-panel').getByRole('button', { name: 'Comment' }).click();
    await expect(page.locator('#right-panel').getByText(/Discussion \(1\)/)).toBeVisible({
      timeout: 5000,
    });

    const rightPanel = page.locator('#right-panel');
    await expect(rightPanel.getByText('No comment text')).not.toBeVisible();
    // RichCommentContent (the read-only renderer) shows a plain <img>, not the
    // `.notecove-image` node-view wrapper the editable composer uses.
    await expect(rightPanel.locator('img')).toBeVisible({ timeout: 5000 });
  });

  test('an image-only note comment shows the image in the read view, not "No comment text"', async ({
    page,
    electronApp,
  }) => {
    const marker = `noteImageOnlyComment${Date.now()}`;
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

    const imagePath = await createTestImageFile(electronApp, testImageDir, 'note-image-only.png');
    const imageData = await fs.readFile(imagePath);
    await dropImageToElement(page, composerSelector, imagePath, imageData);

    await expect(composer.locator('.notecove-image')).toBeAttached({ timeout: 5000 });

    await page.locator('button:has-text("Save")').first().click();
    await expect(page.locator('[data-testid="comment-thread"]')).toBeVisible({ timeout: 5000 });

    const thread = page.locator('[data-testid="comment-thread"]');
    await expect(thread.getByText('No comment text')).not.toBeVisible();
    // RichCommentContent (the read-only renderer) shows a plain <img>, not the
    // `.notecove-image` node-view wrapper the editable composer uses.
    await expect(thread.locator('img')).toBeVisible({ timeout: 5000 });
  });
});
