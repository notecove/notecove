/**
 * Tests for PDFViewer component
 *
 * Key concern: PDF.js worker URL must not use protocol-relative format
 * (//unpkg.com/...) which becomes file://unpkg.com/... in Electron.
 */

import { pdfjs } from 'react-pdf';

describe('PDFViewer worker configuration', () => {
  it('configures PDF.js workerSrc as an absolute URL, not protocol-relative', async () => {
    // Import the component — this triggers the module-level workerSrc assignment
    await import('../PDFViewer');

    // Protocol-relative URLs (starting with //) are broken in Electron's file:// context
    // because they get resolved to file://unpkg.com/... which is invalid
    expect(pdfjs.GlobalWorkerOptions.workerSrc).not.toMatch(/^\/\//);
    expect(pdfjs.GlobalWorkerOptions.workerSrc).not.toBe('');
  });
});
