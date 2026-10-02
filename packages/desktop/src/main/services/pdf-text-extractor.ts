/**
 * PDF Text Extractor
 *
 * Two-tier text extraction for PDF attachments:
 *
 *   Tier 1: pdfjs-dist text layer — fast, zero-cost, works for PDFs that have
 *           embedded text (the vast majority of modern PDFs).
 *
 *   Tier 2: OCR fallback — invoked only when the text layer is absent or too
 *           sparse to be useful (e.g., scanned documents).
 *           • macOS: Apple Vision framework via Swift subprocess
 *           • Windows/Linux: tesseract.js WASM
 *
 * The caller supplies an `ocrFallback` function so that platform detection and
 * subprocess/WASM wiring stay outside this module (easier to test and to swap).
 */

// Use the legacy build so we can run in Node.js without a Worker thread.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

/**
 * Minimum average characters per page for the text layer to be considered
 * "rich enough" to skip OCR.  PDFs with fewer chars/page are treated as scanned.
 */
export const TEXT_LAYER_CHARS_PER_PAGE_THRESHOLD = 50;

interface PdfTextResult {
  /** Extracted text (may be empty string when nothing could be extracted) */
  text: string;
  /** Which extraction path was used */
  method: 'text-layer' | 'ocr' | 'none';
}

interface ExtractPdfTextOptions {
  /** Override process.platform for testing */
  platform?: NodeJS.Platform | string;
  /**
   * Called when the text layer is absent/sparse.  Receives the PDF path and
   * should return the OCR'd text.  If omitted, sparse PDFs get method='none'.
   */
  ocrFallback?: (pdfPath: string) => Promise<string>;
}

/**
 * Extract text from the PDF's embedded text layer using pdfjs-dist.
 *
 * Returns `{ text, pageCount }` where `text` is the concatenated content and
 * `pageCount` is 0 on error (allows callers to distinguish "empty but valid"
 * from "failed to load").
 */
export async function extractTextLayer(
  pdfPath: string
): Promise<{ text: string; pageCount: number }> {
  let doc: pdfjs.PDFDocumentProxy | null = null;
  try {
    const loadingTask = pdfjs.getDocument({
      url: pdfPath,
      disableWorker: true,
    } as Parameters<typeof pdfjs.getDocument>[0]);
    doc = await loadingTask.promise;

    const pageCount = doc.numPages;
    const pageTexts: string[] = [];

    for (let i = 1; i <= pageCount; i++) {
      try {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        // Join items without adding extra spaces — each item's str already includes
        // necessary intra-word spacing. Items with hasEOL get a newline; others are
        // concatenated directly. Adding spaces between every item breaks DOIs and URLs
        // that are split across multiple text runs by the PDF renderer.
        const pageText = content.items
          .map((item) => {
            if (!('str' in item)) return '';
            const ti = item as { str: string; hasEOL: boolean };
            return ti.str + (ti.hasEOL ? '\n' : '');
          })
          .join('');
        pageTexts.push(pageText);
        page.cleanup();
      } catch {
        // Skip unreadable pages
        pageTexts.push('');
      }
    }

    return { text: pageTexts.join('\n'), pageCount };
  } catch (err) {
    console.error(`[PdfTextExtractor] Failed to read text layer of ${pdfPath}:`, err);
    return { text: '', pageCount: 0 };
  } finally {
    void doc?.destroy();
  }
}

/**
 * Extract text from a PDF using the two-tier approach.
 */
export async function extractPdfText(
  pdfPath: string,
  options: ExtractPdfTextOptions = {}
): Promise<PdfTextResult> {
  const { ocrFallback } = options;

  const { text: layerText, pageCount } = await extractTextLayer(pdfPath);

  // Determine if the text layer is rich enough
  const effectivePages = Math.max(pageCount, 1);
  const charsPerPage = layerText.trim().length / effectivePages;
  const isRich = charsPerPage >= TEXT_LAYER_CHARS_PER_PAGE_THRESHOLD;

  if (isRich) {
    return { text: layerText, method: 'text-layer' };
  }

  // Text layer is absent or sparse — try OCR
  if (ocrFallback) {
    try {
      const ocrText = await ocrFallback(pdfPath);
      return { text: ocrText, method: 'ocr' };
    } catch (err) {
      // OCR failed — return empty
      console.error(`[PdfTextExtractor] OCR fallback failed for ${pdfPath}:`, err);
      return { text: '', method: 'none' };
    }
  }

  // No OCR available
  return { text: layerText, method: 'none' };
}
