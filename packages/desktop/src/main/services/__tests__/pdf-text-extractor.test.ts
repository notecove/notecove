/**
 * Tests for PDF text extractor
 *
 * Tests routing logic (text-layer vs OCR fallback) and error handling.
 * pdfjs-dist and subprocess calls are mocked so no real PDFs are needed.
 */

// Mock pdfjs-dist before importing the extractor
jest.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  getDocument: jest.fn(),
  GlobalWorkerOptions: { workerSrc: '' },
  OPS: {},
}));

import * as pdfjsModule from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  extractPdfText,
  extractTextLayer,
  TEXT_LAYER_CHARS_PER_PAGE_THRESHOLD,
} from '../pdf-text-extractor';

const getDocumentMock = pdfjsModule.getDocument as jest.MockedFunction<
  typeof pdfjsModule.getDocument
>;

type FakeTextItem = { str: string; hasEOL?: boolean };

/**
 * Build a fake pdfjs PDFDocumentProxy with the given per-page texts.
 * Each page can be a plain string (→ single item, no EOL) or an array of FakeTextItems.
 */
function makeFakeDoc(pageTexts: (string | FakeTextItem[])[]) {
  const pages = pageTexts.map((input) => {
    const items: FakeTextItem[] =
      typeof input === 'string' ? (input ? [{ str: input }] : []) : input;
    return {
      getTextContent: jest.fn().mockResolvedValue({ items }),
      cleanup: jest.fn(),
    };
  });

  return {
    numPages: pages.length,
    getPage: jest.fn((i: number) => Promise.resolve(pages[i - 1])),
    destroy: jest.fn(),
  };
}

function setupGetDocument(doc: ReturnType<typeof makeFakeDoc>) {
  getDocumentMock.mockReturnValue({
    promise: Promise.resolve(doc as unknown as pdfjsModule.PDFDocumentProxy),
  } as unknown as pdfjsModule.PDFDocumentLoadingTask);
}

describe('pdf-text-extractor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('TEXT_LAYER_CHARS_PER_PAGE_THRESHOLD', () => {
    it('is a positive number', () => {
      expect(TEXT_LAYER_CHARS_PER_PAGE_THRESHOLD).toBeGreaterThan(0);
    });
  });

  describe('extractTextLayer', () => {
    it('concatenates text items across all pages', async () => {
      const doc = makeFakeDoc(['hello world', 'second page content']);
      setupGetDocument(doc);

      const { text, pageCount } = await extractTextLayer('/fake/file.pdf');

      expect(pageCount).toBe(2);
      expect(text).toContain('hello world');
      expect(text).toContain('second page content');
    });

    it('returns empty string for a document with no text items', async () => {
      const doc = makeFakeDoc(['', '']);
      setupGetDocument(doc);

      const { text, pageCount } = await extractTextLayer('/fake/file.pdf');

      expect(pageCount).toBe(2);
      expect(text.trim()).toBe('');
    });

    it('returns empty string and pageCount=0 when pdfjs throws', async () => {
      getDocumentMock.mockReturnValue({
        promise: Promise.reject(new Error('corrupted pdf')),
      } as unknown as pdfjsModule.PDFDocumentLoadingTask);

      const { text, pageCount } = await extractTextLayer('/fake/corrupt.pdf');

      expect(text).toBe('');
      expect(pageCount).toBe(0);
    });

    it('calls destroy() on the document after extraction', async () => {
      const doc = makeFakeDoc(['some text']);
      setupGetDocument(doc);

      await extractTextLayer('/fake/file.pdf');

      expect(doc.destroy).toHaveBeenCalled();
    });

    it('concatenates items on the same line without adding spaces', async () => {
      // DOI-critical: items within a line are joined directly so URLs/DOIs stay intact
      const doc = makeFakeDoc([
        [
          { str: 'https://doi.org/', hasEOL: false },
          { str: '10.1561/1500000019', hasEOL: true },
        ],
      ]);
      setupGetDocument(doc);

      const { text } = await extractTextLayer('/fake/file.pdf');

      // Must be one continuous string — no spaces injected between items
      expect(text).toContain('https://doi.org/10.1561/1500000019');
      expect(text).not.toContain('https://doi.org/ 10');
    });

    it('adds newline after items with hasEOL=true', async () => {
      const doc = makeFakeDoc([
        [
          { str: 'first line', hasEOL: true },
          { str: 'second line', hasEOL: false },
        ],
      ]);
      setupGetDocument(doc);

      const { text } = await extractTextLayer('/fake/file.pdf');

      expect(text).toContain('first line\nsecond line');
    });

    it('preserves DOI split across text items (regression: was broken by .join(" "))', async () => {
      // Real PDFs render DOIs as multiple small text items due to font kerning.
      // The old .join(' ') produced '10 . 1234 / journal . 2024' — breaking the regex.
      const doc = makeFakeDoc([
        [
          { str: 'See doi:', hasEOL: false },
          { str: '10.1234', hasEOL: false },
          { str: '/journal', hasEOL: false },
          { str: '.2024', hasEOL: true },
          { str: 'for details.', hasEOL: false },
        ],
      ]);
      setupGetDocument(doc);

      const { text } = await extractTextLayer('/fake/file.pdf');

      expect(text).toContain('10.1234/journal.2024');
    });
  });

  describe('extractPdfText', () => {
    it('returns text-layer result when text is rich (above threshold)', async () => {
      // 200 chars per page → well above any reasonable threshold
      const richText = 'a'.repeat(200);
      const doc = makeFakeDoc([richText]);
      setupGetDocument(doc);

      const result = await extractPdfText('/fake/file.pdf', { platform: 'linux' });

      expect(result.method).toBe('text-layer');
      expect(result.text).toContain(richText);
    });

    it('falls back to OCR when text layer is sparse', async () => {
      // Only 5 chars for a single page → well below threshold
      const doc = makeFakeDoc(['hi']);
      setupGetDocument(doc);

      const result = await extractPdfText('/fake/scan.pdf', {
        platform: 'linux',
        ocrFallback: jest.fn().mockResolvedValue('scanned text from ocr'),
      });

      expect(result.method).not.toBe('text-layer');
      expect(result.text).toBe('scanned text from ocr');
    });

    it('returns text-layer result for multi-page document with enough total text', async () => {
      // 100 chars per page × 3 pages = 300 total → rich enough
      const pageText = 'a'.repeat(100);
      const doc = makeFakeDoc([pageText, pageText, pageText]);
      setupGetDocument(doc);

      const result = await extractPdfText('/fake/multi.pdf', { platform: 'linux' });

      expect(result.method).toBe('text-layer');
    });

    it('returns method=none when text layer fails and no ocrFallback provided', async () => {
      getDocumentMock.mockReturnValue({
        promise: Promise.reject(new Error('corrupted')),
      } as unknown as pdfjsModule.PDFDocumentLoadingTask);

      const result = await extractPdfText('/fake/corrupt.pdf', { platform: 'linux' });

      expect(result.method).toBe('none');
      expect(result.text).toBe('');
    });

    it('uses ocrFallback when text layer fails on a non-zero-page document', async () => {
      // Make getDocument succeed but with error on getPage
      const doc = {
        numPages: 1,
        getPage: jest.fn().mockRejectedValue(new Error('page load error')),
        destroy: jest.fn(),
      };
      setupGetDocument(doc as unknown as ReturnType<typeof makeFakeDoc>);

      const ocrFallback = jest.fn().mockResolvedValue('ocr fallback text');
      const result = await extractPdfText('/fake/file.pdf', { platform: 'linux', ocrFallback });

      expect(result.method).not.toBe('text-layer');
      expect(result.text).toBe('ocr fallback text');
    });
  });
});
