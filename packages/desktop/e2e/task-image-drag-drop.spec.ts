/**
 * E2E test for gh#106 / Phase 3: dropping an image onto a task's body editor
 * must store the attachment under task storage (media:saveForTask), not under
 * note storage (media:saveForNote) keyed by the task's ID.
 */

import { test, expect, type Page } from './fixtures';
import path from 'path';
import fs from 'fs/promises';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { getFirstSdId, createProject, createTask } from './cross-machine-sync-helpers';
import {
  createTestImageFile,
  dropImageToElement,
  selectTaskInMainWindow,
} from './utils/image-drop-test-helpers';

let testImageDir: string;

async function listMediaForNote(page: Page, sdId: string, noteId: string): Promise<unknown[]> {
  return page.evaluate(
    async ({ sdId, noteId }) => {
      return (
        window as unknown as {
          electronAPI: {
            media: { listForNote: (sdId: string, noteId: string) => Promise<unknown[]> };
          };
        }
      ).electronAPI.media.listForNote(sdId, noteId);
    },
    { sdId, noteId }
  );
}

async function listMediaForTask(page: Page, sdId: string, taskId: string): Promise<unknown[]> {
  return page.evaluate(
    async ({ sdId, taskId }) => {
      return (
        window as unknown as {
          electronAPI: {
            media: { listForTask: (sdId: string, taskId: string) => Promise<unknown[]> };
          };
        }
      ).electronAPI.media.listForTask(sdId, taskId);
    },
    { sdId, taskId }
  );
}

test.beforeEach(async ({ page, testUserDataDir }) => {
  testImageDir = path.join(testUserDataDir, 'test-images');
  await fs.mkdir(testImageDir, { recursive: true });

  await waitForEditorReady(page);
});

test.describe('Task Body Image Drag and Drop Routing (gh#106)', () => {
  test('dropping an image onto a task body stores it under task media, not note media', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getFirstSdId(page);
    const project = await createProject(page, sdId, 'Task Image Routing Project', 'tirt');
    const task = await createTask(page, project.id, 'Task For Image Drop Routing');

    await selectTaskInMainWindow(page, 'Task For Image Drop Routing');

    const rightPanel = page.locator('#right-panel');
    const taskEditor = rightPanel.locator('.ProseMirror:not([aria-label="Add a comment"])');
    await expect(taskEditor).toBeVisible({ timeout: 5000 });
    await taskEditor.click();

    const imagePath = await createTestImageFile(
      electronApp,
      testImageDir,
      'task-body-drop.png',
      [255, 0, 0]
    );
    const imageData = await fs.readFile(imagePath);

    await dropImageToElement(
      page,
      '#right-panel .ProseMirror:not([aria-label="Add a comment"])',
      imagePath,
      imageData
    );

    const imageNode = taskEditor.locator('.notecove-image');
    await expect(imageNode).toBeVisible({ timeout: 5000 });

    const taskMedia = await listMediaForTask(page, sdId, task.id);
    const noteMedia = await listMediaForNote(page, sdId, task.id);

    expect(taskMedia.length).toBe(1);
    expect(noteMedia.length).toBe(0);
  });
});
