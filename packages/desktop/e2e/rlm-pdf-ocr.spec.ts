/**
 * E2E Tests: Real PDF OCR + DOI detection using e2e/fixtures/rlm.pdf
 *
 * "Recursive Language Models" (arXiv 2512.24601) — a real multi-page PDF
 * with embedded text and reference DOIs. This test verifies:
 *
 *   1. FTS: searching "recursive" finds the note that has the PDF attached
 *   2. DOI: the DOI 10.1561/1500000019 (from the bibliography) is detected
 *
 * The DOI test was previously broken because pdfjs text items were joined with
 * spaces, turning "https://doi.org/10.1561/1500000019" into
 * "https: / / doi . org / 10 . 1561 / 1500000019" — the fixed extractor
 * concatenates same-line items without extra spaces so URLs stay intact.
 */

import { test, expect } from './fixtures';
import { getFirstSdId, createNote } from './cross-machine-sync-helpers';
import { waitForAppReady } from './utils/e2e-wait-helpers';
import { join } from 'path';

const RLM_PDF_PATH = join(__dirname, 'fixtures', 'rlm.pdf');

// Known content / DOI in the RLM paper
const SEARCH_TERM = 'recursive';
const EXPECTED_DOI = '10.1561/1500000019'; // bibliography reference DOI

test.describe('RLM PDF — real-world OCR + DOI detection', () => {
  test('FTS search for "recursive" finds the note with rlm.pdf attached', async ({ page }) => {
    await waitForAppReady(page);

    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId);

    const addResult = await page.evaluate(
      async ({ noteId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('note', noteId, sdId, pdfPath);
      },
      { noteId, sdId, pdfPath: RLM_PDF_PATH }
    );

    expect(addResult.attachmentId).toBeTruthy();

    // Large real PDF — allow up to 60s for text extraction + FTS index
    const MAX_WAIT_MS = 60_000;
    const POLL_INTERVAL_MS = 1_000;
    const deadline = Date.now() + MAX_WAIT_MS;

    let found = false;
    while (Date.now() < deadline) {
      const results = await page.evaluate(
        async ({ query }) => {
          return window.electronAPI.note.search(query, 20);
        },
        { query: SEARCH_TERM }
      );

      if (results.some((r: { noteId: string }) => r.noteId === noteId)) {
        found = true;
        break;
      }

      await page.waitForTimeout(POLL_INTERVAL_MS);
    }

    expect(
      found,
      `Note ${noteId} should appear in FTS search for "${SEARCH_TERM}" within ${MAX_WAIT_MS}ms`
    ).toBe(true);
  });

  test('DOI detection finds 10.1561/1500000019 from rlm.pdf bibliography', async ({ page }) => {
    await waitForAppReady(page);

    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId);

    const addResult = await page.evaluate(
      async ({ noteId, sdId, pdfPath }) => {
        return window.electronAPI.attachment.addPdf('note', noteId, sdId, pdfPath);
      },
      { noteId, sdId, pdfPath: RLM_PDF_PATH }
    );

    expect(addResult.attachmentId).toBeTruthy();
    const attachmentId = addResult.attachmentId;

    // Poll getPendingDois — large PDF may take up to 60s
    const MAX_WAIT_MS = 60_000;
    const POLL_INTERVAL_MS = 1_000;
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

    expect(
      detectedDois,
      `Expected to find DOI ${EXPECTED_DOI} in ${JSON.stringify(detectedDois)}`
    ).toContain(EXPECTED_DOI);
  });
});
