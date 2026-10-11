/**
 * Tests for OCR sidecar utilities
 *
 * Verifies path derivation, read (including missing-file fallback), and write.
 */

import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { getOcrSidecarPath, readOcrSidecar, writeOcrSidecar } from '../ocr-sidecar';

/** Converts a POSIX-style literal to the host path format (a no-op on macOS/Linux). */
const nativePath = (p: string): string => path.normalize(p);

describe('OCR sidecar utilities', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-ocr-test-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  describe('getOcrSidecarPath', () => {
    it('returns {attachmentsDir}/{attachmentId}.ocr.txt', () => {
      const result = getOcrSidecarPath('/sd/notes/a/b/note-1/attachments', 'att-abc123');
      expect(result).toBe(nativePath('/sd/notes/a/b/note-1/attachments/att-abc123.ocr.txt'));
    });

    it('handles attachment IDs with mixed characters', () => {
      const result = getOcrSidecarPath('/tmp/attachments', 'att-01j9z3r4x5y6w7v8');
      expect(result).toBe(nativePath('/tmp/attachments/att-01j9z3r4x5y6w7v8.ocr.txt'));
    });
  });

  describe('readOcrSidecar', () => {
    it('returns null when sidecar does not exist', async () => {
      const result = await readOcrSidecar(tmpDir, 'nonexistent-id');
      expect(result).toBeNull();
    });

    it('returns the text content when sidecar exists', async () => {
      const attachmentId = 'att-read-test';
      const expectedText = 'quantum entanglement measurement results\npage 2 of 10';
      await fs.writeFile(path.join(tmpDir, `${attachmentId}.ocr.txt`), expectedText, 'utf-8');

      const result = await readOcrSidecar(tmpDir, attachmentId);
      expect(result).toBe(expectedText);
    });

    it('returns empty string when sidecar exists but is empty', async () => {
      const attachmentId = 'att-empty';
      await fs.writeFile(path.join(tmpDir, `${attachmentId}.ocr.txt`), '', 'utf-8');

      const result = await readOcrSidecar(tmpDir, attachmentId);
      expect(result).toBe('');
    });

    it('preserves unicode content', async () => {
      const attachmentId = 'att-unicode';
      const text = 'Ångström naïve café résumé 日本語 🔬';
      await fs.writeFile(path.join(tmpDir, `${attachmentId}.ocr.txt`), text, 'utf-8');

      const result = await readOcrSidecar(tmpDir, attachmentId);
      expect(result).toBe(text);
    });
  });

  describe('writeOcrSidecar', () => {
    it('writes text to {attachmentsDir}/{attachmentId}.ocr.txt', async () => {
      const attachmentId = 'att-write-test';
      const text = 'superconductivity paper abstract';

      await writeOcrSidecar(tmpDir, attachmentId, text);

      const written = await fs.readFile(path.join(tmpDir, `${attachmentId}.ocr.txt`), 'utf-8');
      expect(written).toBe(text);
    });

    it('overwrites an existing sidecar', async () => {
      const attachmentId = 'att-overwrite';
      await fs.writeFile(path.join(tmpDir, `${attachmentId}.ocr.txt`), 'old text', 'utf-8');

      await writeOcrSidecar(tmpDir, attachmentId, 'new text');

      const written = await fs.readFile(path.join(tmpDir, `${attachmentId}.ocr.txt`), 'utf-8');
      expect(written).toBe('new text');
    });

    it('writes empty string (zero-byte text layer PDF result)', async () => {
      const attachmentId = 'att-zero-ocr';
      await writeOcrSidecar(tmpDir, attachmentId, '');

      const written = await fs.readFile(path.join(tmpDir, `${attachmentId}.ocr.txt`), 'utf-8');
      expect(written).toBe('');
    });

    it('round-trips: write then read returns the same text', async () => {
      const attachmentId = 'att-roundtrip';
      const text = 'laser polarization optics\nwave function collapse';

      await writeOcrSidecar(tmpDir, attachmentId, text);
      const result = await readOcrSidecar(tmpDir, attachmentId);

      expect(result).toBe(text);
    });
  });
});
