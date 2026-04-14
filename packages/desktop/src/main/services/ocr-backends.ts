/**
 * OCR Backends
 *
 * Platform-specific OCR implementations:
 *   - macOS: Apple Vision via `ocr-macos` Swift binary (subprocess)
 *   - Windows/Linux: tesseract.js WASM (in-process)
 *
 * Each backend receives a PDF path and returns extracted text.
 * These are intended for use as the `ocrFallback` in `extractPdfText()`.
 */

import * as path from 'path';
import * as fs from 'fs';
import * as childProcess from 'child_process';
import { promisify } from 'util';
import { app } from 'electron';

const execFile = promisify(childProcess.execFile);

/**
 * Resolve the path to the bundled `ocr-macos` binary.
 *
 * Tries several candidate paths in order — same approach as `sd-folder-icon.ts`:
 * - Production (packaged): `Contents/Resources/ocr-macos` (electron-builder extraResources)
 * - Development: `packages/desktop/bin/ocr-macos`
 *
 * Returns the first accessible path, or the production path as fallback.
 */
function getOcrMacosBinaryPath(): string {
  const appPath = app.getAppPath();
  const candidates = [
    // Production (packaged): mac.extraResources lands in Contents/Resources/
    path.join(appPath, '..', 'ocr-macos'),
    // Development: packages/desktop root → bin/
    path.join(appPath, '..', '..', 'bin', 'ocr-macos'),
    path.join(appPath, 'bin', 'ocr-macos'),
  ];
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // Not accessible — try next
    }
  }
  // Fallback: return the production path (will error at exec time if missing)
  return candidates[0]!;
}

/**
 * OCR a PDF using Apple Vision framework (macOS only).
 *
 * Spawns the `ocr-macos` Swift subprocess, which renders each page and
 * runs VNRecognizeTextRequest.  Returns the full extracted text.
 *
 * @throws if the subprocess exits with non-zero status or the binary is missing.
 */
export async function ocrWithAppleVision(pdfPath: string): Promise<string> {
  const binaryPath = getOcrMacosBinaryPath();
  const { stdout } = await execFile(binaryPath, [pdfPath], {
    timeout: 120_000, // 2 minutes max
    maxBuffer: 10 * 1024 * 1024, // 10 MB
  });
  return stdout.trim();
}

/**
 * OCR a PDF using tesseract.js WASM (cross-platform fallback).
 *
 * Uses pdf-to-png-converter to render pages, then runs Tesseract on each.
 * Returns the full concatenated text from all pages.
 *
 * NOTE: tesseract.js is not bundled by default — install it if you need
 * Windows/Linux OCR support:  pnpm add tesseract.js
 */
export async function ocrWithTesseract(pdfPath: string): Promise<string> {
  // Dynamic require to avoid TypeScript module resolution errors for an optional dep
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let tesseractModule: any;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    tesseractModule = require('tesseract.js');
  } catch {
    throw new Error(
      'tesseract.js is not installed. Run: pnpm --filter @notecove/desktop add tesseract.js'
    );
  }
  const { createWorker } = tesseractModule;
  const { pdfToPng } = await import('pdf-to-png-converter');

  // Render all pages to PNG (150 DPI is a good OCR balance)
  const pages = await pdfToPng(pdfPath, {
    verbosityLevel: 0,
    disableFontFace: true,
  });

  if (pages.length === 0) return '';

  const worker = await createWorker('eng');
  const pageTexts: string[] = [];

  try {
    for (const page of pages) {
      if (!page.content) continue;
      const { data } = await worker.recognize(page.content);
      pageTexts.push(data.text.trim());
    }
  } finally {
    await worker.terminate();
  }

  return pageTexts.filter(Boolean).join('\n\n');
}

/**
 * Build the platform-appropriate OCR fallback function.
 *
 * - macOS → Apple Vision subprocess
 * - Windows/Linux → tesseract.js WASM
 *
 * Returns undefined if no backend is available for this platform.
 */
export function getPlatformOcrFallback(
  platform: NodeJS.Platform = process.platform
): ((pdfPath: string) => Promise<string>) | undefined {
  if (platform === 'darwin') {
    return ocrWithAppleVision;
  }
  if (platform === 'win32' || platform === 'linux') {
    return ocrWithTesseract;
  }
  return undefined;
}
