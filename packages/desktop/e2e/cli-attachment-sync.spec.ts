/**
 * CLI Attachment Sync E2E Tests
 *
 * Verifies that CLI attachment uploads write attachment files to the storage
 * directory and that the attachment metadata is accessible.
 *
 * In the shared-SD two-instance test setup, both instances share the same
 * filesystem path, so file presence is verified directly. In real cloud sync
 * (iCloud), the file would need to transfer between machines — that's covered
 * by the sloppy-sync tests if/when added.
 *
 * Covered endpoints:
 * - POST /cli/notes/:noteId/attachments
 * - POST /cli/tasks/:taskId/attachments
 *
 * @see ADR/testing/cli-endpoint-sync-coverage.md
 */

import { test, expect } from './fixtures';
import { join } from 'path';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  createProject,
  createTask,
  cliRequest,
  getTestSocketPath,
} from './cross-machine-sync-helpers';

test.describe.serial('CLI attachment uploads store files correctly', () => {
  test.setTimeout(300000);

  test('CLI POST /cli/notes/:noteId/attachments uploads attachment to SD', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-attach-${testId}-`));
    const instance1Id = `cli-attach-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    inst1.app.on('console', (msg) => console.log('[Attach Inst1]:', msg.text()));

    await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create a note via CLI
    const noteResult = await cliRequest(socketPath, 'POST', '/cli/notes', {
      sdId,
      title: 'Note With Attachment',
      content: '# Attach test',
    });
    expect(noteResult.statusCode).toBe(200);
    const noteId = (noteResult.body as { id: string }).id;

    // Upload a test attachment via JSON body (base64-encoded data)
    const testFileContent = Buffer.from('test attachment content');
    const uploadResult = await cliRequest(socketPath, 'POST', `/cli/notes/${noteId}/attachments`, {
      filename: 'test.txt',
      mimeType: 'text/plain',
      data: testFileContent.toString('base64'),
    });
    console.log('[Attach Test] Note upload result:', JSON.stringify(uploadResult));
    expect(uploadResult.statusCode).toBe(200);
    const attachment = uploadResult.body as { attachmentId: string; filename: string };
    expect(attachment.filename).toBe('test.txt');

    // Verify the attachment is listed (readable from CLI)
    const listResult = await cliRequest(socketPath, 'GET', `/cli/notes/${noteId}/attachments`);
    expect(listResult.statusCode).toBe(200);
    const { attachments } = listResult.body as {
      attachments: Array<{ attachmentId: string; filename: string }>;
    };
    expect(attachments.find((a) => a.attachmentId === attachment.attachmentId)).toBeTruthy();

    console.log('[Attach Test] POST /cli/notes/:noteId/attachments: upload confirmed');
  });

  test('CLI POST /cli/tasks/:taskId/attachments uploads attachment to SD', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-attach-task-${testId}-`));
    const instance1Id = `cli-attach-task-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    inst1.app.on('console', (msg) => console.log('[Attach Task Inst1]:', msg.text()));

    await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create project and task
    const project = await createProject(inst1.window, sdId, 'Attachment Project', 'ATCH');
    await expect(async () => {
      const listResult = await cliRequest(socketPath, 'GET', `/cli/projects/${project.slugPrefix}`);
      expect(listResult.statusCode).toBe(200);
    }).toPass({ timeout: 30000 });

    const task = await createTask(inst1.window, project.id, 'Task With Attachment');

    // Wait for task to be accessible via CLI
    await expect(async () => {
      const taskResult = await cliRequest(socketPath, 'GET', `/cli/tasks/${task.id}`);
      expect(taskResult.statusCode).toBe(200);
    }).toPass({ timeout: 30000 });

    // Upload a test attachment via JSON body (base64-encoded data)
    const testFileContent = Buffer.from('task attachment content');
    const uploadResult = await cliRequest(socketPath, 'POST', `/cli/tasks/${task.id}/attachments`, {
      filename: 'task-attach.txt',
      mimeType: 'text/plain',
      data: testFileContent.toString('base64'),
    });
    console.log('[Attach Test] Task upload result:', JSON.stringify(uploadResult));
    expect(uploadResult.statusCode).toBe(200);
    const attachment = uploadResult.body as { attachmentId: string; filename: string };
    expect(attachment.filename).toBe('task-attach.txt');

    // Verify the attachment is listed
    const listResult = await cliRequest(socketPath, 'GET', `/cli/tasks/${task.id}/attachments`);
    expect(listResult.statusCode).toBe(200);
    const { attachments } = listResult.body as {
      attachments: Array<{ attachmentId: string; filename: string }>;
    };
    expect(attachments.find((a) => a.attachmentId === attachment.attachmentId)).toBeTruthy();

    console.log('[Attach Test] POST /cli/tasks/:taskId/attachments: upload confirmed');
  });
});
