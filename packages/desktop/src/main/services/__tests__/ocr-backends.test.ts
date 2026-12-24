/**
 * OCR Backends Tests
 *
 * Tests platform-fallback selection, binary path resolution, and (on macOS)
 * the actual ocr-macos binary output against a known PDF.
 */

// Mock electron before importing the module under test
jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => {
      // Resolve to packages/desktop so the binary candidate path works
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const nodePath = require('path');
      return nodePath.join(__dirname, '..', '..', '..', '..');
    }),
  },
}));

import * as path from 'path';
import * as childProcess from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as os from 'os';
import { getPlatformOcrFallback } from '../ocr-backends';

const execFile = promisify(childProcess.execFile);

// Path to the compiled ocr-macos binary (packages/desktop/bin/ocr-macos)
const OCR_BINARY = path.join(__dirname, '..', '..', '..', '..', 'bin', 'ocr-macos');

/** Build a minimal PDF with embedded text that Apple Vision should recognise. */
function createTextLayerPdf(text: string): string {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const contentStream = `BT\n/F1 24 Tf\n72 720 Td\n(${escaped}) Tj\nET`;
  const contentLength = Buffer.byteLength(contentStream, 'utf-8');
  return [
    '%PDF-1.4',
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>\nendobj',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /MacRomanEncoding >>\nendobj',
    `5 0 obj\n<< /Length ${contentLength} >>\nstream\n${contentStream}\nendstream\nendobj`,
    'xref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000266 00000 n \n0000000360 00000 n ',
    'trailer\n<< /Size 6 /Root 1 0 R >>',
    'startxref\n500\n%%EOF',
  ].join('\n');
}

describe('getPlatformOcrFallback', () => {
  it('returns a function for darwin', () => {
    const fallback = getPlatformOcrFallback('darwin');
    expect(fallback).toBeInstanceOf(Function);
  });

  it('returns a function for win32', () => {
    const fallback = getPlatformOcrFallback('win32');
    expect(fallback).toBeInstanceOf(Function);
  });

  it('returns a function for linux', () => {
    const fallback = getPlatformOcrFallback('linux');
    expect(fallback).toBeInstanceOf(Function);
  });

  it('returns undefined for unknown platform', () => {
    const fallback = getPlatformOcrFallback('freebsd' as NodeJS.Platform);
    expect(fallback).toBeUndefined();
  });

  it('uses process.platform when no argument is given', () => {
    const fallback = getPlatformOcrFallback();
    // process.platform in test environment should return something
    if (
      process.platform === 'darwin' ||
      process.platform === 'win32' ||
      process.platform === 'linux'
    ) {
      expect(fallback).toBeInstanceOf(Function);
    } else {
      expect(fallback).toBeUndefined();
    }
  });

  it('darwin fallback is a different function from win32/linux fallback', () => {
    const darwinFallback = getPlatformOcrFallback('darwin');
    const win32Fallback = getPlatformOcrFallback('win32');
    expect(darwinFallback).not.toBe(win32Fallback);
  });
});

// Integration test: only runs on macOS where the binary has been built
const binaryExists =
  process.platform === 'darwin' &&
  (() => {
    try {
      fs.accessSync(OCR_BINARY, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  })();
(binaryExists ? describe : describe.skip)('ocr-macos binary integration', () => {
  let tmpDir: string;
  let pdfPath: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-ocr-backends-test-'));
    pdfPath = path.join(tmpDir, 'test.pdf');
    fs.writeFileSync(pdfPath, createTextLayerPdf('Hello OCR World'), 'utf-8');
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('binary is executable', () => {
    expect(() => fs.accessSync(OCR_BINARY, fs.constants.X_OK)).not.toThrow();
  });

  it('extracts non-empty text from a text-layer PDF', async () => {
    const { stdout } = await execFile(OCR_BINARY, [pdfPath], {
      timeout: 30_000,
      maxBuffer: 10 * 1024 * 1024,
    });
    expect(stdout.trim().length).toBeGreaterThan(0);
  }, 30_000);

  it('extracted text contains recognisable words from the PDF', async () => {
    const { stdout } = await execFile(OCR_BINARY, [pdfPath], {
      timeout: 30_000,
      maxBuffer: 10 * 1024 * 1024,
    });
    // Vision may not reproduce the text exactly, but it should contain at least
    // one word from "Hello OCR World"
    const text = stdout.toLowerCase();
    const hasWord = ['hello', 'ocr', 'world'].some((w) => text.includes(w));
    expect(hasWord).toBe(true);
  }, 30_000);
});
