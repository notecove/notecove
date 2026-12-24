/**
 * Mock for the PDF.js worker URL import.
 * In production, Vite resolves 'pdfjs-dist/build/pdf.worker.min.mjs?url'
 * to the bundled worker file URL. In tests, we return a placeholder.
 */
export default '/mocked-pdf-worker.mjs';
