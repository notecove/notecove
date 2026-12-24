/**
 * E2E Tests: PDF OCR — Full Text Search via Attachment Text
 *
 * Tests the end-to-end PDF OCR pipeline:
 *   1. A PDF with an embedded text layer is attached to a note
 *   2. OcrQueue processes the PDF in the background (pdfjs-dist text layer extraction)
 *   3. The extracted text is stored as a sidecar file and indexed in notes_fts
 *   4. A full-text search for content from the PDF returns the parent note
 *
 * The test uses a PDF with a known, unique text string so the search is unambiguous.
 * pdfjs-dist text-layer extraction runs synchronously enough in Electron's main
 * process that a 15-second poll captures it reliably without an arbitrary sleep.
 */

import { test, expect } from './fixtures';
import { getFirstSdId, createNote } from './cross-machine-sync-helpers';
import { waitForAppReady } from './utils/e2e-wait-helpers';
import { writeFileSync, mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/**
 * Build a minimal PDF with the given text embedded in the content stream.
 * The text goes into a standard BT...ET operator block with Helvetica,
 * which pdfjs-dist reliably extracts from the text layer.
 */
function createTextLayerPdf(text: string): string {
  // Encode the text for PDF content stream (parentheses must be escaped)
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

  const contentStream = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET`;
  const contentLength = Buffer.byteLength(contentStream, 'utf-8');

  const pdf = [
    '%PDF-1.4',
    '1 0 obj',
    '<< /Type /Catalog /Pages 2 0 R >>',
    'endobj',
    '2 0 obj',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    'endobj',
    '3 0 obj',
    '<< /Type /Page /Parent 2 0 R',
    '   /Resources << /Font << /F1 4 0 R >> >>',
    '   /MediaBox [0 0 612 792]',
    '   /Contents 5 0 R >>',
    'endobj',
    '4 0 obj',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica',
    '   /Encoding /MacRomanEncoding >>',
    'endobj',
    '5 0 obj',
    `<< /Length ${contentLength} >>`,
    'stream',
    contentStream,
    'endstream',
    'endobj',
    'xref',
    '0 6',
    '0000000000 65535 f ',
    // Offsets are approximate — most PDF readers tolerate this for test PDFs
    '0000000009 00000 n ',
    '0000000058 00000 n ',
    '0000000115 00000 n ',
    '0000000266 00000 n ',
    '0000000360 00000 n ',
    'trailer',
    '<< /Size 6 /Root 1 0 R >>',
    'startxref',
    '500',
    '%%EOF',
  ].join('\n');

  return pdf;
}

/**
 * Write a text-layer PDF to a temp file and return its path.
 */
function writeTempPdf(text: string): string {
  const pdfContent = createTextLayerPdf(text);
  const tempDir = mkdtempSync(join(tmpdir(), 'notecove-ocr-test-'));
  const pdfPath = join(tempDir, 'searchable.pdf');
  writeFileSync(pdfPath, pdfContent, 'utf-8');
  return pdfPath;
}

test.describe('PDF OCR — full-text search via attachment text', () => {
  test('search finds note via text embedded in a PDF attachment', async ({ page }) => {
    await waitForAppReady(page);

    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId);

    // A unique phrase unlikely to appear in any other note
    const uniquePhrase = `quantumocr${Date.now()}`;
    const pdfPath = writeTempPdf(`Abstract: ${uniquePhrase} theory of everything`);

    // Add the PDF via IPC — this enqueues it for background OCR
    const addResult = await page.evaluate(
      async ({ noteId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('note', noteId, sdId, pdfPath);
      },
      { noteId, sdId, pdfPath }
    );

    expect(addResult.attachmentId).toBeTruthy();

    // Poll note:search until the unique phrase appears in the FTS index.
    // OcrQueue processes the PDF via pdfjs-dist (text layer) in the background —
    // for a simple 1-page text-layer PDF this should complete in < 5 seconds.
    const MAX_WAIT_MS = 15_000;
    const POLL_INTERVAL_MS = 500;
    const deadline = Date.now() + MAX_WAIT_MS;

    let found = false;
    while (Date.now() < deadline) {
      const results = await page.evaluate(
        async ({ query }) => {
          return window.electronAPI.note.search(query, 10);
        },
        { query: uniquePhrase }
      );

      if (results.some((r: { noteId: string }) => r.noteId === noteId)) {
        found = true;
        break;
      }

      await page.waitForTimeout(POLL_INTERVAL_MS);
    }

    expect(
      found,
      `Note ${noteId} should appear in FTS search for "${uniquePhrase}" within ${MAX_WAIT_MS}ms`
    ).toBe(true);
  });
});
