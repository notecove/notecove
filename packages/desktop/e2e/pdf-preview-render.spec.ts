/**
 * E2E Tests: PDF preview rendering (NOTE-x1z regression guard)
 *
 * The in-app PDF viewer renders with react-pdf, whose pdf.js worker must match react-pdf's
 * bundled pdf.js API version. When they diverge, pdf.js hard-fails and the viewer shows an
 * endless spinner / "Failed to load PDF" — exactly the bug reported in NOTE-x1z.
 *
 * This test opens the viewer against a real PDF in the compiled Electron bundle and asserts
 * that an actual page canvas renders (not the error state). It is the end-to-end counterpart
 * to the pure-node version-parity unit guard (pdf-worker-version.test.ts): unit catches the
 * version skew at build time, this catches an actual render failure for any reason.
 */

import { test, expect } from './fixtures';
import { getFirstSdId, createNote } from './cross-machine-sync-helpers';
import { waitForAppReady, waitForEditorReady } from './utils/e2e-wait-helpers';
import { writeFileSync, mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/** Minimal single-page PDF with a text-bearing content stream. */
function writeTempPdf(): string {
  const contentStream = 'BT\n/F1 24 Tf\n72 720 Td\n(Hello PDF) Tj\nET';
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
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>',
    'endobj',
    '4 0 obj',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    'endobj',
    '5 0 obj',
    `<< /Length ${contentLength} >>`,
    'stream',
    contentStream,
    'endstream',
    'endobj',
    'trailer',
    '<< /Size 6 /Root 1 0 R >>',
    '%%EOF',
  ].join('\n');
  const dir = mkdtempSync(join(tmpdir(), 'notecove-pdf-render-'));
  const p = join(dir, 'render.pdf');
  writeFileSync(p, pdf, 'utf-8');
  return p;
}

test.describe('PDF preview rendering', () => {
  test('renders a PDF page canvas in the viewer (no load failure)', async ({ page }) => {
    await waitForAppReady(page);
    const sdId = await getFirstSdId(page);

    // Create a note and attach a PDF to it via IPC.
    const { id: noteId } = await createNote(page, sdId);
    const attachmentId = await page.evaluate(
      async ({ noteId, sdId, pdfPath }) => {
        const res = await window.electronAPI.attachment.addPdf('note', noteId, sdId, pdfPath);
        return res.attachmentId;
      },
      { noteId, sdId, pdfPath: writeTempPdf() }
    );
    expect(attachmentId).toBeTruthy();

    // Open the editor so the PDFViewerWrapper (which listens for the open event) is mounted.
    await page.getByTitle('Create note').click();
    await waitForEditorReady(page);

    // Open the viewer for the attached PDF. The wrapper reads the ids from the event detail,
    // so it targets our PDF note regardless of which note the editor currently shows.
    await page.evaluate(
      ({ noteId, sdId, attachmentId }) => {
        window.dispatchEvent(
          new CustomEvent('notecove:pdf:open', {
            detail: { attachmentId, sdId, itemType: 'note', itemId: noteId },
          })
        );
      },
      { noteId, sdId, attachmentId }
    );

    // The actual page canvas must render (proves the worker/API versions match and pdf.js ran).
    await expect(page.locator('.react-pdf__Page__canvas')).toBeVisible({ timeout: 20000 });

    // And the error state must NOT be shown.
    await expect(page.getByText('Failed to load PDF')).toHaveCount(0);
  });
});
