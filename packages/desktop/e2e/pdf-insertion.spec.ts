/**
 * E2E Tests: PDF Insertion
 *
 * Tests the complete workflow of inserting PDF attachments into notes.
 * Verifies file picker, storage, database records, and editor integration.
 *
 * @see plans/task-attachments/PLAN.md Phase 2.6
 */

import { test, expect } from '@playwright/test';
import {
  setupTest,
  createNoteViaAPI,
  openNoteInEditor,
  waitForEditorToSettle,
  type TestContext,
} from './test-helpers';

/**
 * Create a minimal valid PDF file for testing
 */
function createTestPDF(): Buffer {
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

test.describe('PDF Insertion', () => {
  let ctx: TestContext;

  test.beforeEach(async () => {
    ctx = await setupTest();
  });

  test.afterEach(async () => {
    if (ctx?.cleanup) {
      await ctx.cleanup();
    }
  });

  test('should insert PDF attachment into note via IPC', async () => {
    const { page } = ctx;
    // Create a note
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with PDF',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    // Get active SD
    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    expect(sdId).toBeTruthy();

    // Create test PDF
    const testPdfData = createTestPDF();

    // Add PDF via IPC
    const attachmentId = await page.evaluate(
      async ({ noteId, sdId, pdfData }) => {
        return window.electronAPI.attachment.addPdf(
          'note',
          noteId,
          sdId,
          new Uint8Array(pdfData),
          'test.pdf'
        );
      },
      {
        noteId,
        sdId,
        pdfData: Array.from(testPdfData),
      }
    );

    expect(attachmentId).toBeTruthy();
    expect(typeof attachmentId).toBe('string');
    expect(attachmentId.length).toBeGreaterThan(0);

    // Verify attachment exists in database
    const attachment = await page.evaluate(
      async ({ attachmentId }) => {
        const { database } = (window as any).__testContext;
        return database.getAttachment(attachmentId);
      },
      { attachmentId }
    );

    expect(attachment).toBeTruthy();
    expect(attachment.id).toBe(attachmentId);
    expect(attachment.type).toBe('pdf');
    expect(attachment.filename).toBe('test.pdf');
    expect(attachment.mime_type).toBe('application/pdf');
    expect(attachment.size).toBeGreaterThan(0);
  });

  test('should insert PDF node into editor', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with PDF node',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const testPdfData = createTestPDF();

    // Add PDF
    const attachmentId = await page.evaluate(
      async ({ noteId, sdId, pdfData }) => {
        return window.electronAPI.attachment.addPdf(
          'note',
          noteId,
          sdId,
          new Uint8Array(pdfData),
          'test.pdf'
        );
      },
      { noteId, sdId, pdfData: Array.from(testPdfData) }
    );

    // Insert PDF node into editor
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

    // Wait for PDF node to render
    await page.waitForTimeout(500);

    // Verify PDF node is visible
    const pdfNode = page.locator('.notecove-pdf').first();
    await expect(pdfNode).toBeVisible();

    // Verify PDF node has correct attributes
    const pdfAttrs = await pdfNode.evaluate((node) => ({
      attachmentId: node.getAttribute('data-attachment-id'),
      sdId: node.getAttribute('data-sd-id'),
      filename: node.getAttribute('data-filename'),
      pageCount: node.getAttribute('data-page-count'),
    }));

    expect(pdfAttrs.attachmentId).toBe(attachmentId);
    expect(pdfAttrs.sdId).toBe(sdId);
    expect(pdfAttrs.filename).toBe('test.pdf');
    expect(pdfAttrs.pageCount).toBe('1');
  });

  test('should load PDF thumbnail', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with PDF thumbnail',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const testPdfData = createTestPDF();

    const attachmentId = await page.evaluate(
      async ({ noteId, sdId, pdfData }) => {
        return window.electronAPI.attachment.addPdf(
          'note',
          noteId,
          sdId,
          new Uint8Array(pdfData),
          'test.pdf'
        );
      },
      { noteId, sdId, pdfData: Array.from(testPdfData) }
    );

    await page.evaluate(
      ({ attachmentId, sdId }) => {
        const editor = (window as any).__testEditor;
        editor.commands.insertPDF({
          attachmentId,
          sdId,
          filename: 'test.pdf',
          pageCount: 1,
        });
      },
      { attachmentId, sdId }
    );

    await page.waitForTimeout(1000);

    // Verify either thumbnail or placeholder is visible
    const pdfNode = page.locator('.notecove-pdf').first();
    await expect(pdfNode).toBeVisible();

    // Check if thumbnail loaded or placeholder is shown
    const hasImage = await pdfNode.locator('.notecove-pdf-thumbnail-image').isVisible();
    const hasPlaceholder = await pdfNode.locator('.notecove-pdf-thumbnail-placeholder').isVisible();

    // One of them should be visible
    expect(hasImage || hasPlaceholder).toBe(true);

    // No error should be shown
    const errorPlaceholder = pdfNode.locator('.notecove-pdf-error');
    await expect(errorPlaceholder).not.toBeVisible();
  });

  test('should handle multiple PDF insertions', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with multiple PDFs',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const testPdfData = createTestPDF();

    // Add two PDFs
    const attachmentId1 = await page.evaluate(
      async ({ noteId, sdId, pdfData }) => {
        return window.electronAPI.attachment.addPdf(
          'note',
          noteId,
          sdId,
          new Uint8Array(pdfData),
          'document1.pdf'
        );
      },
      { noteId, sdId, pdfData: Array.from(testPdfData) }
    );

    const attachmentId2 = await page.evaluate(
      async ({ noteId, sdId, pdfData }) => {
        return window.electronAPI.attachment.addPdf(
          'note',
          noteId,
          sdId,
          new Uint8Array(pdfData),
          'document2.pdf'
        );
      },
      { noteId, sdId, pdfData: Array.from(testPdfData) }
    );

    // Insert both PDFs into editor
    await page.evaluate(
      ({ attachmentId1, attachmentId2, sdId }) => {
        const editor = (window as any).__testEditor;
        editor.commands.insertPDF({
          attachmentId: attachmentId1,
          sdId,
          filename: 'document1.pdf',
          pageCount: 1,
        });
        editor.commands.insertPDF({
          attachmentId: attachmentId2,
          sdId,
          filename: 'document2.pdf',
          pageCount: 1,
        });
      },
      { attachmentId1, attachmentId2, sdId }
    );

    await page.waitForTimeout(500);

    // Verify both PDF nodes are visible
    const pdfNodes = page.locator('.notecove-pdf');
    await expect(pdfNodes).toHaveCount(2);

    // Verify both have different attachment IDs
    const pdf1 = pdfNodes.first();
    const pdf2 = pdfNodes.nth(1);

    const attrs1 = await pdf1.getAttribute('data-attachment-id');
    const attrs2 = await pdf2.getAttribute('data-attachment-id');

    expect(attrs1).toBe(attachmentId1);
    expect(attrs2).toBe(attachmentId2);

    // Verify filenames are displayed
    const filename1 = await pdf1.locator('.notecove-pdf-filename').textContent();
    const filename2 = await pdf2.locator('.notecove-pdf-filename').textContent();

    expect(filename1).toBe('document1.pdf');
    expect(filename2).toBe('document2.pdf');
  });

  test('should persist PDF attachment after note reload', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with persistent PDF',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const testPdfData = createTestPDF();

    const attachmentId = await page.evaluate(
      async ({ noteId, sdId, pdfData }) => {
        return window.electronAPI.attachment.addPdf(
          'note',
          noteId,
          sdId,
          new Uint8Array(pdfData),
          'persistent.pdf'
        );
      },
      { noteId, sdId, pdfData: Array.from(testPdfData) }
    );

    await page.evaluate(
      ({ attachmentId, sdId }) => {
        const editor = (window as any).__testEditor;
        editor.commands.insertPDF({
          attachmentId,
          sdId,
          filename: 'persistent.pdf',
          pageCount: 1,
        });
      },
      { attachmentId, sdId }
    );

    await page.waitForTimeout(500);

    // Reload the page
    await page.reload();
    await waitForEditorToSettle(page);

    // Reopen the note
    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);
    await page.waitForTimeout(500);

    // Verify PDF node still exists
    const pdfNode = page.locator('.notecove-pdf').first();
    await expect(pdfNode).toBeVisible();

    const persistedAttachmentId = await pdfNode.getAttribute('data-attachment-id');
    expect(persistedAttachmentId).toBe(attachmentId);

    // Verify attachment still in database
    const attachment = await page.evaluate(
      async ({ attachmentId }) => {
        const { database } = (window as any).__testContext;
        return database.getAttachment(attachmentId);
      },
      { attachmentId }
    );

    expect(attachment).toBeTruthy();
    expect(attachment.filename).toBe('persistent.pdf');
  });

  test('should get PDF path via IPC', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with PDF path',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const testPdfData = createTestPDF();

    const attachmentId = await page.evaluate(
      async ({ noteId, sdId, pdfData }) => {
        return window.electronAPI.attachment.addPdf(
          'note',
          noteId,
          sdId,
          new Uint8Array(pdfData),
          'path-test.pdf'
        );
      },
      { noteId, sdId, pdfData: Array.from(testPdfData) }
    );

    // Get PDF path (verify it exists)
    const pdfPath = await page.evaluate(
      async ({ noteId, sdId, attachmentId }) => {
        return window.electronAPI.attachment.getPdfPath('note', noteId, sdId, attachmentId);
      },
      { noteId, sdId, attachmentId }
    );

    expect(pdfPath).toBeTruthy();
    expect(typeof pdfPath).toBe('string');
    expect(pdfPath).toContain('.pdf');
  });

  test('should delete PDF attachment via IPC', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with deletable PDF',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const testPdfData = createTestPDF();

    const attachmentId = await page.evaluate(
      async ({ noteId, sdId, pdfData }) => {
        return window.electronAPI.attachment.addPdf(
          'note',
          noteId,
          sdId,
          new Uint8Array(pdfData),
          'delete-test.pdf'
        );
      },
      { noteId, sdId, pdfData: Array.from(testPdfData) }
    );

    // Verify attachment exists
    let attachment = await page.evaluate(
      async ({ attachmentId }) => {
        const { database } = (window as any).__testContext;
        return database.getAttachment(attachmentId);
      },
      { attachmentId }
    );

    expect(attachment).toBeTruthy();
    expect(attachment.deleted_at).toBeNull();

    // Delete PDF (soft delete)
    await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.deletePdf(attachmentId);
      },
      { attachmentId }
    );

    // Verify attachment is marked as deleted
    attachment = await page.evaluate(
      async ({ attachmentId }) => {
        const { database } = (window as any).__testContext;
        return database.getAttachment(attachmentId);
      },
      { attachmentId }
    );

    expect(attachment).toBeTruthy();
    expect(attachment.deleted_at).toBeTruthy();
    expect(typeof attachment.deleted_at).toBe('number');
  });

  test('should display page count in PDF node', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with page count',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const testPdfData = createTestPDF();

    const attachmentId = await page.evaluate(
      async ({ noteId, sdId, pdfData }) => {
        return window.electronAPI.attachment.addPdf(
          'note',
          noteId,
          sdId,
          new Uint8Array(pdfData),
          'pages-test.pdf'
        );
      },
      { noteId, sdId, pdfData: Array.from(testPdfData) }
    );

    await page.evaluate(
      ({ attachmentId, sdId }) => {
        const editor = (window as any).__testEditor;
        editor.commands.insertPDF({
          attachmentId,
          sdId,
          filename: 'pages-test.pdf',
          pageCount: 5,
        });
      },
      { attachmentId, sdId }
    );

    await page.waitForTimeout(500);

    // Verify page count is displayed
    const pdfNode = page.locator('.notecove-pdf').first();
    const pagesEl = pdfNode.locator('.notecove-pdf-pages');
    await expect(pagesEl).toBeVisible();

    const pageText = await pagesEl.textContent();
    expect(pageText).toBe('5 pages');
  });
});
