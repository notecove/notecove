/**
 * E2E Tests: Attachment Restore Flow
 *
 * Tests that attachments are properly restored when notes/tasks are
 * restored from the Recently Deleted folder.
 *
 * @see plans/task-attachments/PLAN.md Phase 3.7.2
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

test.describe('Attachment Restore Flow', () => {
  let ctx: TestContext;

  test.beforeEach(async () => {
    ctx = await setupTest();
  });

  test.afterEach(async () => {
    if (ctx?.cleanup) {
      await ctx.cleanup();
    }
  });

  test('should restore PDF attachment when note is restored from trash', async () => {
    const { page } = ctx;

    // Create a note
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with PDF to delete',
      content: 'This note has an attachment',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const pdfPath = createTempPDF();

    // Add PDF attachment
    const result = await page.evaluate(
      async ({ noteId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('note', noteId, sdId, pdfPath);
      },
      { noteId, sdId, pdfPath }
    );

    const attachmentId = result.attachmentId;
    expect(attachmentId).toBeTruthy();

    // Verify attachment is not deleted initially
    const attachmentBeforeDelete = await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.getAttachment(attachmentId);
      },
      { attachmentId }
    );
    expect(attachmentBeforeDelete).toBeTruthy();
    expect(attachmentBeforeDelete.deleted_at).toBeNull();

    // Delete the note (soft delete)
    await page.evaluate(
      async ({ noteId }) => {
        return window.electronAPI.note.delete(noteId);
      },
      { noteId }
    );

    // Verify attachment is marked as deleted
    await expect(async () => {
      const attachmentAfterNoteDelete = await page.evaluate(
        async ({ attachmentId }) => {
          return window.electronAPI.attachment.getAttachment(attachmentId);
        },
        { attachmentId }
      );
      expect(attachmentAfterNoteDelete).toBeTruthy();
      expect(attachmentAfterNoteDelete.deleted_at).not.toBeNull();
    }).toPass({ timeout: 5000 });

    // Restore the note
    await page.evaluate(
      async ({ noteId }) => {
        return window.electronAPI.note.restore(noteId);
      },
      { noteId }
    );

    // Verify attachment is restored (deleted_at cleared)
    await expect(async () => {
      const attachmentAfterRestore = await page.evaluate(
        async ({ attachmentId }) => {
          return window.electronAPI.attachment.getAttachment(attachmentId);
        },
        { attachmentId }
      );
      expect(attachmentAfterRestore).toBeTruthy();
      expect(attachmentAfterRestore.deleted_at).toBeNull();
    }).toPass({ timeout: 5000 });
  });

  test('should restore video attachment when note is restored from trash', async () => {
    const { page } = ctx;

    // Create a note
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with video to delete',
      content: 'This note has a video',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());

    // Create minimal test video
    const base64MP4 =
      'AAAAGGZ0eXBpc29tAAACAGlzb21pc28yYXZjMQAAAAhmcmVlAAAAE21kYXQAAAAKSEVMTE8gTVA0';
    const testVideoData = Buffer.from(base64MP4, 'base64');
    const tempDir = mkdtempSync(join(tmpdir(), 'notecove-video-test-'));
    const videoPath = join(tempDir, 'test-video.mp4');
    writeFileSync(videoPath, testVideoData);

    // Add video attachment
    const result = await page.evaluate(
      async ({ noteId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('note', noteId, sdId, videoPath);
      },
      { noteId, sdId, videoPath }
    );

    const attachmentId = result.attachmentId;
    expect(attachmentId).toBeTruthy();

    // Verify attachment is not deleted initially
    const attachmentBeforeDelete = await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.getAttachment(attachmentId);
      },
      { attachmentId }
    );
    expect(attachmentBeforeDelete).toBeTruthy();
    expect(attachmentBeforeDelete.deleted_at).toBeNull();

    // Delete the note
    await page.evaluate(
      async ({ noteId }) => {
        return window.electronAPI.note.delete(noteId);
      },
      { noteId }
    );

    // Verify attachment is marked as deleted
    await expect(async () => {
      const attachmentAfterNoteDelete = await page.evaluate(
        async ({ attachmentId }) => {
          return window.electronAPI.attachment.getAttachment(attachmentId);
        },
        { attachmentId }
      );
      expect(attachmentAfterNoteDelete).toBeTruthy();
      expect(attachmentAfterNoteDelete.deleted_at).not.toBeNull();
    }).toPass({ timeout: 5000 });

    // Restore the note
    await page.evaluate(
      async ({ noteId }) => {
        return window.electronAPI.note.restore(noteId);
      },
      { noteId }
    );

    // Verify attachment is restored
    await expect(async () => {
      const attachmentAfterRestore = await page.evaluate(
        async ({ attachmentId }) => {
          return window.electronAPI.attachment.getAttachment(attachmentId);
        },
        { attachmentId }
      );
      expect(attachmentAfterRestore).toBeTruthy();
      expect(attachmentAfterRestore.deleted_at).toBeNull();
    }).toPass({ timeout: 5000 });
  });

  test('should restore multiple attachments when note is restored', async () => {
    const { page } = ctx;

    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with multiple attachments',
      content: 'This note has PDF and video',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());

    // Add PDF
    const pdfPath = createTempPDF();
    const pdfResult = await page.evaluate(
      async ({ noteId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('note', noteId, sdId, pdfPath);
      },
      { noteId, sdId, pdfPath }
    );
    const pdfAttachmentId = pdfResult.attachmentId;

    // Add video
    const base64MP4 =
      'AAAAGGZ0eXBpc29tAAACAGlzb21pc28yYXZjMQAAAAhmcmVlAAAAE21kYXQAAAAKSEVMTE8gTVA0';
    const testVideoData = Buffer.from(base64MP4, 'base64');
    const tempDir = mkdtempSync(join(tmpdir(), 'notecove-video-test-'));
    const videoPath = join(tempDir, 'test-video.mp4');
    writeFileSync(videoPath, testVideoData);

    const videoResult = await page.evaluate(
      async ({ noteId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('note', noteId, sdId, videoPath);
      },
      { noteId, sdId, videoPath }
    );
    const videoAttachmentId = videoResult.attachmentId;

    // Delete the note
    await page.evaluate(
      async ({ noteId }) => {
        return window.electronAPI.note.delete(noteId);
      },
      { noteId }
    );

    // Verify both attachments are deleted
    await expect(async () => {
      const pdfAfterDelete = await page.evaluate(
        async ({ attachmentId }) => {
          return window.electronAPI.attachment.getAttachment(attachmentId);
        },
        { attachmentId: pdfAttachmentId }
      );
      const videoAfterDelete = await page.evaluate(
        async ({ attachmentId }) => {
          return window.electronAPI.attachment.getAttachment(attachmentId);
        },
        { attachmentId: videoAttachmentId }
      );

      expect(pdfAfterDelete.deleted_at).not.toBeNull();
      expect(videoAfterDelete.deleted_at).not.toBeNull();
    }).toPass({ timeout: 5000 });

    // Restore the note
    await page.evaluate(
      async ({ noteId }) => {
        return window.electronAPI.note.restore(noteId);
      },
      { noteId }
    );

    // Verify both attachments are restored
    await expect(async () => {
      const pdfAfterRestore = await page.evaluate(
        async ({ attachmentId }) => {
          return window.electronAPI.attachment.getAttachment(attachmentId);
        },
        { attachmentId: pdfAttachmentId }
      );
      const videoAfterRestore = await page.evaluate(
        async ({ attachmentId }) => {
          return window.electronAPI.attachment.getAttachment(attachmentId);
        },
        { attachmentId: videoAttachmentId }
      );

      expect(pdfAfterRestore.deleted_at).toBeNull();
      expect(videoAfterRestore.deleted_at).toBeNull();
    }).toPass({ timeout: 5000 });
  });
});
