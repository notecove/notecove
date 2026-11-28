/**
 * Phase 6 (gh#106 follow-up): cross-instance sync verification for task
 * attachments. Confirms that the task-body-image routing fix (Phase 3) and
 * the comment-image-store fix (Phase 4) write real, disk-backed attachments
 * that replicate via CRDT/file sync to a second instance sharing the same
 * storage directory, and are retrievable there via the CLI `task attachments`
 * endpoint. Per Phase 4's finding, the comment-attached image shows up as
 * `anchored: false` (comment contentJson isn't scanned by the content-
 * anchoring pass), while the task-body image is `anchored: true`.
 */

import { test, expect } from './fixtures';
import { join } from 'path';
import { mkdtempSync } from 'fs';
import fs from 'fs/promises';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  createProject,
  createTask,
  cliRequest,
  getTestSocketPath,
} from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import {
  createTestImageFile,
  dropImageToElement,
  selectTaskInMainWindow,
} from './utils/image-drop-test-helpers';

test.describe('Task attachment cross-instance sync (gh#106, Phase 6)', () => {
  test.setTimeout(180000);

  test('task-body image drop AND task-comment image drop both sync to a second instance, retrievable via CLI there', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-task-attach-sync-${testId}-`));
    const testImageDir = mkdtempSync(join(tmpdir(), `notecove-task-attach-images-${testId}-`));

    const instance1Id = `task-attach-sync-${testId}-01`;
    const instance2Id = `task-attach-sync-${testId}-02`;
    const instance2SocketPath = getTestSocketPath(instance2Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: instance2Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst1.app.on('console', (msg) => console.log('[Instance1]:', msg.text()));
    inst2.app.on('console', (msg) => console.log('[Instance2]:', msg.text()));

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);
    const project = await createProject(inst1.window, sdId, 'Task Attach Sync', 'tas');

    // Wait for the project to sync to instance 2 before proceeding.
    await expect(async () => {
      const projects = await inst2.window.evaluate(async () => {
        return window.electronAPI.project.list();
      });
      expect(projects.length).toBeGreaterThan(0);
    }).toPass({ timeout: 30000 });

    const task = await createTask(inst1.window, project.id, 'Task Attach Sync Target');

    await selectTaskInMainWindow(inst1.window, task.title);

    // Drop an image onto the task body — should land as an anchored task
    // attachment (Phase 3's itemType-aware routing fix).
    const rightPanel = inst1.window.locator('#right-panel');
    const taskEditor = rightPanel.locator('.ProseMirror:not([aria-label="Add a comment"])');
    await expect(taskEditor).toBeVisible({ timeout: 5000 });
    await taskEditor.click();

    const bodyImagePath = await createTestImageFile(
      inst1.app,
      testImageDir,
      'body.png',
      [255, 0, 0]
    );
    const bodyImageData = await fs.readFile(bodyImagePath);
    await dropImageToElement(
      inst1.window,
      '#right-panel .ProseMirror:not([aria-label="Add a comment"])',
      bodyImagePath,
      bodyImageData
    );
    await expect(taskEditor.locator('.notecove-image')).toBeVisible({ timeout: 5000 });

    // Drop an image into a new task comment — should land as an unanchored
    // task attachment (Phase 4's comment-image-store fix).
    const composerSelector = '#right-panel [aria-label="Add a comment"]';
    const composer = inst1.window.locator(composerSelector);
    await expect(composer).toBeVisible({ timeout: 5000 });
    await composer.click();
    await inst1.window.keyboard.type('Comment with an attached image');

    const commentImagePath = await createTestImageFile(
      inst1.app,
      testImageDir,
      'comment.png',
      [0, 255, 0]
    );
    const commentImageData = await fs.readFile(commentImagePath);
    await dropImageToElement(inst1.window, composerSelector, commentImagePath, commentImageData);
    await expect(composer.locator('.notecove-image')).toBeAttached({ timeout: 5000 });

    await rightPanel.getByRole('button', { name: 'Comment' }).click();
    await expect(rightPanel.getByText(/Discussion \(1\)/)).toBeVisible({ timeout: 5000 });

    // Verify both attachments are retrievable on instance 2 via its own CLI endpoint.
    await expect(async () => {
      const result = await cliRequest(
        instance2SocketPath,
        'GET',
        `/cli/tasks/${task.id}/attachments`
      );
      expect(result.statusCode).toBe(200);
      const attachments = (
        result.body as {
          attachments: Array<{ type: string; anchored?: boolean; mimeType?: string }>;
        }
      ).attachments;
      expect(attachments.length).toBe(2);

      const anchored = attachments.filter((a) => a.anchored !== false);
      const unanchored = attachments.filter((a) => a.anchored === false);
      expect(anchored.length).toBe(1);
      expect(unanchored.length).toBe(1);
      // The content-anchored entry is derived from the ProseMirror node, not a disk
      // scan, so it carries `type` but not `mimeType` (see cli-server.ts's
      // enrichedContent mapping) — only the unanchored disk-scanned entry does.
      expect(anchored[0]?.type).toBe('image');
      expect(unanchored[0]?.type).toBe('image');
      expect(unanchored[0]?.mimeType).toMatch(/^image\//);
    }).toPass({ timeout: 60000 });
  });
});
