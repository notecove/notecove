/**
 * E2E Tests: DOI Detection from PDF OCR
 *
 * Tests the end-to-end DOI surfacing pipeline:
 *   1. A PDF with an embedded text layer containing a DOI is attached to a note
 *   2. OcrQueue extracts the text and runs DOI detection (gated on BIBTEX entitlement)
 *   3. The DOI is persisted to the attachments.dois column
 *   4. getPendingDois() returns the DOI so the editor can show the banner
 *
 * In the E2E environment the app runs in dev mode (app.isPackaged === false) so
 * all features — including BIBTEX — are entitled without a license key.
 */

import { test, expect } from './fixtures';
import { getFirstSdId, createNote } from './cross-machine-sync-helpers';
import { waitForAppReady } from './utils/e2e-wait-helpers';
import { writeFileSync, mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/**
 * Build a minimal text-layer PDF containing the given text.
 * pdfjs-dist reliably extracts text from this format.
 */
function createTextLayerPdf(text: string): string {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const contentStream = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET`;
  const contentLength = Buffer.byteLength(contentStream, 'utf-8');

  return [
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
}

function writeTempPdf(text: string): string {
  const tempDir = mkdtempSync(join(tmpdir(), 'notecove-doi-test-'));
  const pdfPath = join(tempDir, 'doi-paper.pdf');
  writeFileSync(pdfPath, createTextLayerPdf(text), 'utf-8');
  return pdfPath;
}

test.describe('DOI detection from PDF OCR', () => {
  test('getPendingDois returns DOI after OCR processes a PDF containing a DOI', async ({
    page,
  }) => {
    await waitForAppReady(page);

    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId);

    // Use a unique DOI so results can't be confused with other tests
    const testDoi = `10.9999/notecove-test-${Date.now()}`;
    // Pad text so pdfjs text-layer extraction threshold (50 chars/page avg) is met
    const pdfText = `Abstract: This paper discusses important research. doi:${testDoi}. See references for more details about this work.`;
    const pdfPath = writeTempPdf(pdfText);

    // Add PDF to the note — triggers background OCR
    const addResult = await page.evaluate(
      async ({ noteId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('note', noteId, sdId, pdfPath);
      },
      { noteId, sdId, pdfPath }
    );

    expect(addResult.attachmentId).toBeTruthy();
    const attachmentId = addResult.attachmentId;

    // Poll getPendingDois until OCR completes and DOI is persisted.
    // pdfjs text-layer extraction is fast; 15s is a generous timeout.
    const MAX_WAIT_MS = 15_000;
    const POLL_INTERVAL_MS = 500;
    const deadline = Date.now() + MAX_WAIT_MS;

    let detectedDois: string[] = [];
    while (Date.now() < deadline) {
      const entries = await page.evaluate(
        async ({ noteId, sdId }) => {
          return window.electronAPI.attachment.getPendingDois('note', noteId, sdId);
        },
        { noteId, sdId }
      );

      const entry = entries.find(
        (e: { attachmentId: string; dois: string[] }) => e.attachmentId === attachmentId
      );
      if (entry && entry.dois.length > 0) {
        detectedDois = entry.dois;
        break;
      }

      await page.waitForTimeout(POLL_INTERVAL_MS);
    }

    expect(
      detectedDois.length,
      `Should have detected at least one DOI within ${MAX_WAIT_MS}ms`
    ).toBeGreaterThan(0);

    expect(detectedDois).toContain(testDoi);
  });

  test('clearDois removes the pending DOI from getPendingDois', async ({ page }) => {
    await waitForAppReady(page);

    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId);

    const testDoi = `10.9999/notecove-clear-test-${Date.now()}`;
    const pdfText = `Research paper with doi:${testDoi} embedded in the abstract for testing purposes here.`;
    const pdfPath = writeTempPdf(pdfText);

    const addResult = await page.evaluate(
      async ({ noteId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('note', noteId, sdId, pdfPath);
      },
      { noteId, sdId, pdfPath }
    );

    const attachmentId = addResult.attachmentId;

    // Wait for DOI to appear
    const MAX_WAIT_MS = 15_000;
    const POLL_INTERVAL_MS = 500;
    const deadline = Date.now() + MAX_WAIT_MS;

    let appeared = false;
    while (Date.now() < deadline) {
      const entries = await page.evaluate(
        async ({ noteId, sdId }) => {
          return window.electronAPI.attachment.getPendingDois('note', noteId, sdId);
        },
        { noteId, sdId }
      );
      const entry = entries.find(
        (e: { attachmentId: string; dois: string[] }) => e.attachmentId === attachmentId
      );
      if (entry && entry.dois.length > 0) {
        appeared = true;
        break;
      }
      await page.waitForTimeout(POLL_INTERVAL_MS);
    }

    expect(appeared, 'DOI should appear before clearDois is tested').toBe(true);

    // Clear the DOI
    await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.clearDois(attachmentId);
      },
      { attachmentId }
    );

    // getPendingDois should no longer return it
    const entriesAfterClear = await page.evaluate(
      async ({ noteId, sdId }) => {
        return window.electronAPI.attachment.getPendingDois('note', noteId, sdId);
      },
      { noteId, sdId }
    );

    const entryAfterClear = entriesAfterClear.find(
      (e: { attachmentId: string; dois: string[] }) => e.attachmentId === attachmentId
    );
    expect(entryAfterClear).toBeUndefined();
  });
});
