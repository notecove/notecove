/**
 * E2E Tests: Task Attachments
 *
 * Tests that PDF and video attachments work with tasks.
 * Tasks use the same attachment infrastructure as notes.
 *
 * @see plans/task-attachments/PLAN.md Phase 4
 */

import { test, expect } from '@playwright/test';
import {
  setupTest,
  createNoteViaAPI,
  openNoteInEditor,
  waitForEditorToSettle,
  type TestContext,
} from './test-helpers';
import { writeFileSync, mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/**
 * Create a minimal valid PDF file for testing
 */
function createTestPDFBuffer(): Buffer {
  const pdfContent = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R] /Count 1 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>
endobj
4 0 obj
<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>
endobj
5 0 obj
<< /Length 44 >>
stream
BT
/F1 12 Tf
100 700 Td
(Test PDF) Tj
ET
endstream
endobj
xref
0 6
0000000000 65535 f
0000000009 00000 n
0000000058 00000 n
0000000115 00000 n
0000000262 00000 n
0000000341 00000 n
trailer
<< /Size 6 /Root 1 0 R >>
startxref
433
%%EOF
`;
  return Buffer.from(pdfContent, 'utf-8');
}

function createTempPDF(): string {
  const testPdfData = createTestPDFBuffer();
  const tempDir = mkdtempSync(join(tmpdir(), 'notecove-pdf-test-'));
  const pdfPath = join(tempDir, 'test.pdf');
  writeFileSync(pdfPath, testPdfData);
  return pdfPath;
}

function createTempVideo(): string {
  const base64MP4 = 'AAAAGGZ0eXBpc29tAAACAGlzb21pc28yYXZjMQAAAAhmcmVlAAAAE21kYXQAAAAKSEVMTE8gTVA0';
  const testVideoData = Buffer.from(base64MP4, 'base64');
  const tempDir = mkdtempSync(join(tmpdir(), 'notecove-video-test-'));
  const videoPath = join(tempDir, 'test-video.mp4');
  writeFileSync(videoPath, testVideoData);
  return videoPath;
}

test.describe('Task Attachments', () => {
  let ctx: TestContext;
  let projectId: string;

  test.beforeEach(async () => {
    ctx = await setupTest();
    const { page } = ctx;

    // Create a project for tasks
    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const project = await page.evaluate(
      async ({ sdId }) => {
        return window.electronAPI.project.create({
          sdId,
          name: 'Test Project',
          slugPrefix: 'TEST',
        });
      },
      { sdId }
    );
    projectId = project.id;

    await page.waitForTimeout(1000); // Wait for project to be fully created
  });

  test.afterEach(async () => {
    if (ctx?.cleanup) {
      await ctx.cleanup();
    }
  });

  test('should add PDF attachment to task', async () => {
    const { page } = ctx;

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());

    // Create a task
    const task = await page.evaluate(
      async ({ projectId, sdId }) => {
        return window.electronAPI.task.create({
          projectId,
          sdId,
          title: 'Task with PDF',
          description: 'This task has a PDF attachment',
        });
      },
      { projectId, sdId }
    );

    const taskId = task.id;
    expect(taskId).toBeTruthy();

    // Add PDF attachment to task
    const pdfPath = createTempPDF();
    const result = await page.evaluate(
      async ({ taskId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('task', taskId, sdId, pdfPath);
      },
      { taskId, sdId, pdfPath }
    );

    expect(result.attachmentId).toBeTruthy();
    expect(result.filename).toBeTruthy();
    expect(result.filename).toContain('.pdf');
    expect(result.pageCount).toBeGreaterThan(0);

    // Verify attachment can be retrieved
    const pdfPathResult = await page.evaluate(
      async ({ taskId, sdId, attachmentId }) => {
        return window.electronAPI.attachment.getPdfPath('task', taskId, sdId, attachmentId);
      },
      { taskId, sdId, attachmentId: result.attachmentId }
    );

    expect(pdfPathResult).toBeTruthy();
    expect(pdfPathResult).toContain('.pdf');
  });

  test('should add video attachment to task', async () => {
    const { page } = ctx;

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());

    // Create a task
    const task = await page.evaluate(
      async ({ projectId, sdId }) => {
        return window.electronAPI.task.create({
          projectId,
          sdId,
          title: 'Task with video',
          description: 'This task has a video attachment',
        });
      },
      { projectId, sdId }
    );

    const taskId = task.id;

    // Add video attachment to task
    const videoPath = createTempVideo();
    const result = await page.evaluate(
      async ({ taskId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('task', taskId, sdId, videoPath);
      },
      { taskId, sdId, videoPath }
    );

    expect(result.attachmentId).toBeTruthy();

    // Verify attachment can be retrieved
    const videoPathResult = await page.evaluate(
      async ({ taskId, sdId, attachmentId }) => {
        return window.electronAPI.attachment.getVideoPath('task', taskId, sdId, attachmentId);
      },
      { taskId, sdId, attachmentId: result.attachmentId }
    );

    expect(videoPathResult).toBeTruthy();
    expect(videoPathResult).toContain('.mp4');
  });

  test('should delete PDF attachment from task', async () => {
    const { page } = ctx;

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());

    // Create task with PDF
    const task = await page.evaluate(
      async ({ projectId, sdId }) => {
        return window.electronAPI.task.create({
          projectId,
          sdId,
          title: 'Task with deletable PDF',
          description: 'PDF will be deleted',
        });
      },
      { projectId, sdId }
    );

    const pdfPath = createTempPDF();
    const result = await page.evaluate(
      async ({ taskId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('task', taskId, sdId, pdfPath);
      },
      { taskId: task.id, sdId, pdfPath }
    );

    const attachmentId = result.attachmentId;

    // Delete the PDF attachment
    await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.deletePdf(attachmentId);
      },
      { attachmentId }
    );

    // Verify attachment is marked as deleted
    const attachment = await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.getAttachment(attachmentId);
      },
      { attachmentId }
    );

    expect(attachment).toBeTruthy();
    expect(attachment.deleted_at).not.toBeNull();
  });

  test('should delete video attachment from task', async () => {
    const { page } = ctx;

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());

    // Create task with video
    const task = await page.evaluate(
      async ({ projectId, sdId }) => {
        return window.electronAPI.task.create({
          projectId,
          sdId,
          title: 'Task with deletable video',
          description: 'Video will be deleted',
        });
      },
      { projectId, sdId }
    );

    const videoPath = createTempVideo();
    const result = await page.evaluate(
      async ({ taskId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('task', taskId, sdId, videoPath);
      },
      { taskId: task.id, sdId, videoPath }
    );

    const attachmentId = result.attachmentId;

    // Delete the video attachment
    await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.deletePdf(attachmentId);
      },
      { attachmentId }
    );

    // Verify attachment is marked as deleted
    const attachment = await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.getAttachment(attachmentId);
      },
      { attachmentId }
    );

    expect(attachment).toBeTruthy();
    expect(attachment.deleted_at).not.toBeNull();
  });

  test('should restore task attachments when task is deleted and restored', async () => {
    const { page } = ctx;

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());

    // Create task with attachment
    const task = await page.evaluate(
      async ({ projectId, sdId }) => {
        return window.electronAPI.task.create({
          projectId,
          sdId,
          title: 'Task to delete and restore',
          description: 'Has attachment',
        });
      },
      { projectId, sdId }
    );

    const taskId = task.id;
    const originalFolderId = task.folderId;

    const pdfPath = createTempPDF();
    const result = await page.evaluate(
      async ({ taskId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('task', taskId, sdId, pdfPath);
      },
      { taskId, sdId, pdfPath }
    );

    const attachmentId = result.attachmentId;

    // Verify attachment exists and is not deleted
    const attachmentBeforeDelete = await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.getAttachment(attachmentId);
      },
      { attachmentId }
    );
    expect(attachmentBeforeDelete).toBeTruthy();
    expect(attachmentBeforeDelete.deleted_at).toBeNull();

    // Delete the task (soft delete)
    await page.evaluate(
      async ({ taskId }) => {
        return window.electronAPI.task.delete(taskId);
      },
      { taskId }
    );

    await page.waitForTimeout(500);

    // Verify attachment is marked as deleted
    const attachmentAfterDelete = await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.getAttachment(attachmentId);
      },
      { attachmentId }
    );
    expect(attachmentAfterDelete).toBeTruthy();
    expect(attachmentAfterDelete.deleted_at).not.toBeNull();

    // Restore the task by moving it (moving a deleted task restores it)
    await page.evaluate(
      async ({ taskId, folderId }) => {
        return window.electronAPI.task.move(taskId, folderId);
      },
      { taskId, folderId: originalFolderId }
    );

    await page.waitForTimeout(500);

    // Verify attachment is restored (deleted_at cleared)
    const attachmentAfterRestore = await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.getAttachment(attachmentId);
      },
      { attachmentId }
    );
    expect(attachmentAfterRestore).toBeTruthy();
    expect(attachmentAfterRestore.deleted_at).toBeNull();
  });
});
