/**
 * Mock for pdfjs-dist/legacy/build/pdf.mjs
 *
 * Used in Jest tests to avoid ESM `import.meta` issues.
 * Tests that actually need PDF text extraction functionality
 * (pdf-text-extractor.test.ts) override this mock with jest.mock().
 */

export const getDocument = jest.fn().mockReturnValue({
  promise: Promise.resolve({
    numPages: 0,
    getPage: jest.fn(),
    destroy: jest.fn().mockResolvedValue(undefined),
  }),
});
