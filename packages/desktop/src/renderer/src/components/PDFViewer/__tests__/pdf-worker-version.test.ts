/**
 * Guard test: the pdf.js WORKER version must equal react-pdf's bundled pdfjs API version.
 *
 * pdf.js hard-fails ("The API version X does not match the Worker version Y") when the
 * main-thread API (provided by react-pdf's own pdfjs-dist) and the worker (bundled by the
 * desktop app from its top-level pdfjs-dist) are different versions. That mismatch renders
 * every PDF as an endless spinner / "Failed to load PDF" — the NOTE-x1z regression.
 *
 * This is the future-proofing tripwire: if a future dependency bump moves either copy, this
 * test goes red in CI before the broken build can ship.
 *
 * NOTE: jest mocks both `react-pdf` (jest.config.js) and the `?url` worker import, so we
 * cannot observe the real bundle through normal imports. We instead resolve the REAL packages
 * on disk using node's own resolver (via createRequire) and read their package.json directly,
 * bypassing jest's moduleNameMapper entirely.
 */

import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { readFileSync } from 'node:fs';

const nodeRequire = createRequire(__filename);

function versionOf(packageJsonPath: string): string {
  return JSON.parse(readFileSync(packageJsonPath, 'utf8')).version as string;
}

describe('pdf.js worker / API version parity', () => {
  it('worker pdfjs-dist version equals react-pdf bundled pdfjs version', () => {
    // The worker PDFViewer.tsx imports comes from the desktop package's top-level pdfjs-dist.
    const workerPdfjsPkg = nodeRequire.resolve('pdfjs-dist/package.json');

    // react-pdf provides the main-thread API from its OWN (possibly nested) pdfjs-dist.
    const reactPdfPkg = nodeRequire.resolve('react-pdf/package.json');
    const apiPdfjsPkg = nodeRequire.resolve('pdfjs-dist/package.json', {
      paths: [dirname(reactPdfPkg)],
    });

    const workerVersion = versionOf(workerPdfjsPkg);
    const apiVersion = versionOf(apiPdfjsPkg);

    expect(workerVersion).toBe(apiVersion);
  });
});
