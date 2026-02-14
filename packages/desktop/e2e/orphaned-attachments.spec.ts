/**
 * E2E Tests: Orphaned Attachment Handling
 *
 * Tests behavior when attachment files are manually deleted from the filesystem
 * outside of NoteCove. Verifies that:
 * - Missing files are detected
 * - Error states are shown to the user
 * - Broken attachments can be deleted from the editor
 *
 * @see plans/task-attachments/PLAN.md Phase 3.7.3
 */

import { test, expect } from '@playwright/test';
import { promises as fs } from 'fs';
import {
  setupTest,
  createNoteViaAPI,
  openNoteInEditor,
  waitForEditorToSettle,
  type TestContext,
} from './test-helpers';
import { writeFileSync, unlinkSync, mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/**
 * Create a minimal valid PDF file for testing and write to temp file
 * @returns Path to the temporary PDF file
 */
function createTempPDF(): string {
  const testPdfData = createTestPDFBuffer();
  const tempDir = mkdtempSync(join(tmpdir(), 'notecove-pdf-test-'));
  const pdfPath = join(tempDir, 'test.pdf');
  writeFileSync(pdfPath, testPdfData);
  return pdfPath;
}

/**
 * Create a minimal valid PDF file buffer for testing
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

/**
 * Create a minimal valid MP4 file for testing and write to temp file
 * @returns Path to the temporary video file
 */
function createTempVideo(): string {
  const testVideoData = createTestVideoBuffer();
  const tempDir = mkdtempSync(join(tmpdir(), 'notecove-video-test-'));
  const videoPath = join(tempDir, 'test-video.mp4');
  writeFileSync(videoPath, testVideoData);
  return videoPath;
}

/**
 * Create a minimal valid MP4 file buffer for testing
 * This is a tiny MP4 with a single black frame
 */
function createTestVideoBuffer(): Buffer {
  // Minimal MP4 with ftyp and mdat boxes
  // This is a base64-encoded minimal MP4 file (1 frame, black)
  const base64MP4 = 'AAAAGGZ0eXBpc29tAAACAGlzb21pc28yYXZjMQAAAAhmcmVlAAAAE21kYXQAAAAKSEVMTE8gTVA0';
  return Buffer.from(base64MP4, 'base64');
}

test.describe('Orphaned Attachment Handling', () => {
  let ctx: TestContext;

  test.beforeEach(async () => {
    ctx = await setupTest();
  });

  test.afterEach(async () => {
    if (ctx?.cleanup) {
      await ctx.cleanup();
    }
  });

  test('should show error state when PDF file is manually deleted', async () => {
    const { page } = ctx;
    // Create a note with a PDF attachment
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with PDF',
      content: '',
    });

    // Open the note in the editor
    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    // Get active SD ID
    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    expect(sdId).toBeTruthy();

    // Create a test PDF file
    const pdfPath = createTempPDF();

    // Add PDF attachment via IPC
    const result = await page.evaluate(
      async ({ noteId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('note', noteId, sdId, pdfPath);
      },
      {
        noteId,
        sdId,
        pdfPath,
      }
    );

    const attachmentId = result.attachmentId;

    expect(attachmentId).toBeTruthy();

    // Insert PDF into editor
    await page.evaluate(
      ({ attachmentId, sdId }) => {
        const editor = (window as any).__testEditor;
        if (!editor) throw new Error('Editor not available');
        editor.commands.insertPDF({
          attachmentId,
          sdId,
          filename: 'test.pdf',
          pageCount: 1,
        });
      },
      { attachmentId, sdId }
    );

    await page.waitForTimeout(500); // Wait for PDF node to render

    // Verify PDF node is visible and thumbnail loads
    const pdfNode = page.locator('.notecove-pdf').first();
    await expect(pdfNode).toBeVisible();

    // Wait for thumbnail to load (may take a moment)
    await page.waitForTimeout(1000);

    // Get the attachment file path
    const attachmentPath = await page.evaluate(
      async ({ noteId, sdId, attachmentId }) => {
        return window.electronAPI.attachment.getPdfPath('note', noteId, sdId, attachmentId);
      },
      { noteId, sdId, attachmentId }
    );

    expect(attachmentPath).toBeTruthy();

    // Manually delete the PDF file from the filesystem
    await fs.unlink(attachmentPath!);

    // Also delete the thumbnail if it exists
    const thumbnailPath = attachmentPath!.replace(/\.pdf$/, '_thumb.jpg');
    try {
      await fs.unlink(thumbnailPath);
    } catch (error) {
      // Thumbnail might not exist, ignore
    }

    // Reload the note to trigger a fresh render
    await page.reload();
    await waitForEditorToSettle(page);

    // Open the same note again
    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    // Wait for the PDF node to attempt loading
    await page.waitForTimeout(1000);

    // Verify error state is shown
    const errorPlaceholder = page.locator('.notecove-pdf-error').first();
    await expect(errorPlaceholder).toBeVisible();
    await expect(errorPlaceholder).toContainText('PDF not found');
  });

  test('should allow deleting orphaned PDF via context menu', async () => {
    const { page } = ctx;
    // Create a note with a PDF attachment
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with orphaned PDF',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    expect(sdId).toBeTruthy();

    // Create a test PDF file
    const pdfPath = createTempPDF();

    // Add PDF attachment
    const result = await page.evaluate(
      async ({ noteId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('note', noteId, sdId, pdfPath);
      },
      {
        noteId,
        sdId,
        pdfPath,
      }
    );

    const attachmentId = result.attachmentId;

    // Insert PDF into editor
    await page.evaluate(
      ({ attachmentId, sdId }) => {
        const editor = (window as any).__testEditor;
        if (!editor) throw new Error('Editor not available');
        editor.commands.insertPDF({
          attachmentId,
          sdId,
          filename: 'test.pdf',
          pageCount: 1,
        });
      },
      { attachmentId, sdId }
    );

    await page.waitForTimeout(500);

    // Get and delete the PDF file
    const attachmentPath = await page.evaluate(
      async ({ noteId, sdId, attachmentId }) => {
        return window.electronAPI.attachment.getPdfPath('note', noteId, sdId, attachmentId);
      },
      { noteId, sdId, attachmentId }
    );

    await fs.unlink(attachmentPath!);

    // Reload to show error state
    await page.reload();
    await waitForEditorToSettle(page);
    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);
    await page.waitForTimeout(1000);

    // Right-click on the PDF node to open context menu
    const pdfNode = page.locator('.notecove-pdf').first();
    await pdfNode.click({ button: 'right' });

    // Wait for context menu
    await page.waitForSelector('role=menu[name="PDF context menu"]', { state: 'visible' });

    // Click "Delete PDF" option
    await page.click('role=menuitem:has-text("Delete PDF")');

    // Verify PDF node is removed from editor
    await expect(pdfNode).not.toBeVisible();

    // Verify attachment is marked for deletion in database
    const attachment = await page.evaluate(
      async ({ attachmentId }) => {
        const { database } = (window as any).__testContext;
        return database.getAttachment(attachmentId);
      },
      { attachmentId }
    );

    expect(attachment).toBeTruthy();
    expect(attachment.deleted_at).toBeTruthy();
  });

  test('should show error state when video file is manually deleted', async () => {
    const { page } = ctx;
    // Create a note with a video attachment
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with video',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    expect(sdId).toBeTruthy();

    // Create a minimal test video file
    const videoPath = createTempVideo();

    // Add video attachment
    const result = await page.evaluate(
      async ({ noteId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('note', noteId, sdId, videoPath);
      },
      {
        noteId,
        sdId,
        videoPath,
      }
    );

    const attachmentId = result.attachmentId;

    expect(attachmentId).toBeTruthy();

    // Insert video into editor
    await page.evaluate(
      ({ attachmentId, sdId }) => {
        const editor = (window as any).__testEditor;
        if (!editor) throw new Error('Editor not available');
        editor.commands.insertVideo({
          attachmentId,
          sdId,
          filename: 'test-video.mp4',
          duration: 5,
          width: 640,
          height: 480,
        });
      },
      { attachmentId, sdId }
    );

    await page.waitForTimeout(1000);

    // Verify video node is visible
    const videoNode = page.locator('.notecove-video').first();
    await expect(videoNode).toBeVisible();

    // Get the video file path
    const actualVideoPath = await page.evaluate(
      async ({ noteId, sdId, attachmentId }) => {
        return window.electronAPI.attachment.getVideoPath('note', noteId, sdId, attachmentId);
      },
      { noteId, sdId, attachmentId }
    );

    expect(actualVideoPath).toBeTruthy();

    // Manually delete the video file
    await fs.unlink(actualVideoPath!);

    // Reload to trigger fresh render
    await page.reload();
    await waitForEditorToSettle(page);
    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);
    await page.waitForTimeout(1000);

    // Verify error state is shown
    const errorPlaceholder = page.locator('.notecove-video-error').first();
    await expect(errorPlaceholder).toBeVisible();
    await expect(errorPlaceholder).toContainText('Video not found');
  });

  test('should handle multiple orphaned attachments', async () => {
    const { page } = ctx;
    // Create a note with multiple attachments
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with multiple attachments',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const pdfPath1 = createTempPDF();
    const pdfPath2 = createTempPDF();

    // Add two PDF attachments
    const result1 = await page.evaluate(
      async ({ noteId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('note', noteId, sdId, pdfPath);
      },
      { noteId, sdId, pdfPath: pdfPath1 }
    );

    const result2 = await page.evaluate(
      async ({ noteId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('note', noteId, sdId, pdfPath);
      },
      { noteId, sdId, pdfPath: pdfPath2 }
    );

    const attachmentId1 = result1.attachmentId;
    const attachmentId2 = result2.attachmentId;

    // Insert both PDFs into editor
    await page.evaluate(
      ({ attachmentId1, attachmentId2, sdId }) => {
        const editor = (window as any).__testEditor;
        editor.commands.insertPDF({
          attachmentId: attachmentId1,
          sdId,
          filename: 'first.pdf',
          pageCount: 1,
        });
        editor.commands.insertPDF({
          attachmentId: attachmentId2,
          sdId,
          filename: 'second.pdf',
          pageCount: 1,
        });
      },
      { attachmentId1, attachmentId2, sdId }
    );

    await page.waitForTimeout(1000);

    // Delete only the first PDF file
    const path1 = await page.evaluate(
      async ({ noteId, sdId, attachmentId }) => {
        return window.electronAPI.attachment.getPdfPath('note', noteId, sdId, attachmentId);
      },
      { noteId, sdId, attachmentId: attachmentId1 }
    );

    await fs.unlink(path1!);

    // Reload
    await page.reload();
    await waitForEditorToSettle(page);
    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);
    await page.waitForTimeout(1000);

    // Verify first PDF shows error, second PDF is normal
    const allPdfNodes = page.locator('.notecove-pdf');
    await expect(allPdfNodes).toHaveCount(2);

    const errorPlaceholders = page.locator('.notecove-pdf-error:visible');
    await expect(errorPlaceholders).toHaveCount(1);

    // Verify the error is for the first PDF
    const firstPdfError = allPdfNodes.first().locator('.notecove-pdf-error');
    await expect(firstPdfError).toBeVisible();
  });
});
