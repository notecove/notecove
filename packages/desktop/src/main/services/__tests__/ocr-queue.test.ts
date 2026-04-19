/**
 * Tests for OcrQueue service
 *
 * Verifies: enqueue, serial processing, extracted text storage,
 * note attachment_text aggregation, deduplication, error handling,
 * and entitlement-gated DOI extraction.
 */

import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { OcrQueue } from '../ocr-queue';
import type { Database } from '@notecove/shared';
import { createMockDatabaseAsReal } from '../../__tests__/test-utils';
import type { DesktopEntitlementService } from '../../entitlements/desktop-entitlement-service';
import type { EventBus } from '../../events/event-bus';

// Mock pdf-text-extractor
jest.mock('../pdf-text-extractor', () => ({
  extractPdfText: jest.fn(),
  TEXT_LAYER_CHARS_PER_PAGE_THRESHOLD: 50,
}));

import { extractPdfText } from '../pdf-text-extractor';

const mockExtractPdfText = extractPdfText as jest.MockedFunction<typeof extractPdfText>;

describe('OcrQueue', () => {
  let tmpDir: string;
  let attachmentsDir: string;
  let mockDb: jest.Mocked<Database>;
  let queue: OcrQueue;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-ocr-queue-test-'));
    attachmentsDir = path.join(tmpDir, 'attachments');
    await fs.mkdir(attachmentsDir, { recursive: true });

    mockDb = createMockDatabaseAsReal({
      setExtractedText: jest.fn().mockResolvedValue(undefined),
      updateAttachmentText: jest.fn().mockResolvedValue(undefined),
      setAttachmentDois: jest.fn().mockResolvedValue(undefined),
    }) as jest.Mocked<Database>;

    queue = new OcrQueue(mockDb);

    jest.clearAllMocks();
  });

  afterEach(async () => {
    queue.stop();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  describe('enqueue', () => {
    it('adds an item to the queue', () => {
      queue.enqueue({
        attachmentId: 'att-1',
        sdId: 'sd-1',
        noteId: 'note-1',
        itemType: 'note',
        attachmentsDir,
      });
      expect(queue.size()).toBe(1);
    });

    it('deduplicates: same attachmentId is not added twice', () => {
      queue.enqueue({
        attachmentId: 'att-1',
        sdId: 'sd-1',
        noteId: 'note-1',
        itemType: 'note',
        attachmentsDir,
      });
      queue.enqueue({
        attachmentId: 'att-1',
        sdId: 'sd-1',
        noteId: 'note-1',
        itemType: 'note',
        attachmentsDir,
      });
      expect(queue.size()).toBe(1);
    });

    it('allows different attachments', () => {
      queue.enqueue({
        attachmentId: 'att-1',
        sdId: 'sd-1',
        noteId: 'note-1',
        itemType: 'note',
        attachmentsDir,
      });
      queue.enqueue({
        attachmentId: 'att-2',
        sdId: 'sd-1',
        noteId: 'note-1',
        itemType: 'note',
        attachmentsDir,
      });
      expect(queue.size()).toBe(2);
    });
  });

  describe('processNext', () => {
    it('extracts text from the PDF and writes a sidecar', async () => {
      // Create a fake PDF file
      const pdfPath = path.join(attachmentsDir, 'att-1.pdf');
      await fs.writeFile(pdfPath, 'fake pdf content');

      mockExtractPdfText.mockResolvedValue({ text: 'laser polarization', method: 'text-layer' });

      queue.enqueue({
        attachmentId: 'att-1',
        sdId: 'sd-1',
        noteId: 'note-1',
        itemType: 'note',
        attachmentsDir,
      });
      await queue.processNext();

      // Sidecar should be written
      const sidecar = await fs.readFile(path.join(attachmentsDir, 'att-1.ocr.txt'), 'utf-8');
      expect(sidecar).toBe('laser polarization');

      // DB should be updated
      expect(mockDb.setExtractedText).toHaveBeenCalledWith('att-1', 'laser polarization');
    });

    it('aggregates all sidecars for the note and calls updateAttachmentText', async () => {
      // Two sidecars already exist for this note
      await fs.writeFile(path.join(attachmentsDir, 'att-existing.ocr.txt'), 'existing text');

      // Create a new PDF to process
      const pdfPath = path.join(attachmentsDir, 'att-2.pdf');
      await fs.writeFile(pdfPath, 'fake pdf');

      mockExtractPdfText.mockResolvedValue({ text: 'new ocr text', method: 'ocr' });

      queue.enqueue({
        attachmentId: 'att-2',
        sdId: 'sd-1',
        noteId: 'note-1',
        itemType: 'note',
        attachmentsDir,
      });
      await queue.processNext();

      // updateAttachmentText should be called with combined text from both sidecars
      expect(mockDb.updateAttachmentText).toHaveBeenCalledWith(
        'note-1',
        expect.stringContaining('existing text')
      );
      expect(mockDb.updateAttachmentText).toHaveBeenCalledWith(
        'note-1',
        expect.stringContaining('new ocr text')
      );
    });

    it('skips processing if sidecar already exists', async () => {
      // Sidecar already written
      await fs.writeFile(path.join(attachmentsDir, 'att-done.ocr.txt'), 'already extracted');

      queue.enqueue({
        attachmentId: 'att-done',
        sdId: 'sd-1',
        noteId: 'note-1',
        itemType: 'note',
        attachmentsDir,
      });
      await queue.processNext();

      // Should not call extractPdfText or setExtractedText again
      expect(mockExtractPdfText).not.toHaveBeenCalled();
      expect(mockDb.setExtractedText).not.toHaveBeenCalled();
    });

    it('handles extraction errors gracefully without throwing', async () => {
      const pdfPath = path.join(attachmentsDir, 'att-err.pdf');
      await fs.writeFile(pdfPath, 'fake pdf');

      mockExtractPdfText.mockRejectedValue(new Error('extraction failed'));

      queue.enqueue({
        attachmentId: 'att-err',
        sdId: 'sd-1',
        noteId: 'note-1',
        itemType: 'note',
        attachmentsDir,
      });

      await expect(queue.processNext()).resolves.not.toThrow();
    });

    it('does nothing when queue is empty', async () => {
      await expect(queue.processNext()).resolves.not.toThrow();
      expect(mockExtractPdfText).not.toHaveBeenCalled();
    });

    it('decrements queue size after processing', async () => {
      const pdfPath = path.join(attachmentsDir, 'att-1.pdf');
      await fs.writeFile(pdfPath, 'fake pdf');
      mockExtractPdfText.mockResolvedValue({ text: 'text', method: 'text-layer' });

      queue.enqueue({
        attachmentId: 'att-1',
        sdId: 'sd-1',
        noteId: 'note-1',
        itemType: 'note',
        attachmentsDir,
      });
      expect(queue.size()).toBe(1);

      await queue.processNext();
      expect(queue.size()).toBe(0);
    });
  });

  describe('DOI entitlement gating', () => {
    const item = () => ({
      attachmentId: 'att-doi',
      sdId: 'sd-1',
      noteId: 'note-1',
      itemType: 'note' as const,
      attachmentsDir,
    });

    async function setupPdf(text: string): Promise<void> {
      await fs.writeFile(path.join(attachmentsDir, 'att-doi.pdf'), 'fake pdf');
      mockExtractPdfText.mockResolvedValue({ text, method: 'text-layer' });
    }

    function makeEntitlement(entitled: boolean): jest.Mocked<DesktopEntitlementService> {
      return {
        isFeatureEntitled: jest.fn().mockReturnValue(entitled),
      } as unknown as jest.Mocked<DesktopEntitlementService>;
    }

    it('emits dois when bibtex entitlement is active', async () => {
      const emitFn = jest.fn();
      const mockBus = { emit: emitFn } as unknown as EventBus;
      const entSvc = makeEntitlement(true);
      const q = new OcrQueue(mockDb, mockBus, entSvc);

      await setupPdf('see doi:10.1234/test.2024 for details');
      q.enqueue(item());
      await q.processNext();

      expect(emitFn).toHaveBeenCalledTimes(1);
      const emitted = emitFn.mock.calls[0][0];
      expect(emitted.payload.dois).toEqual(['10.1234/test.2024']);
    });

    it('does not emit dois when bibtex entitlement is inactive', async () => {
      const emitFn = jest.fn();
      const mockBus = { emit: emitFn } as unknown as EventBus;
      const entSvc = makeEntitlement(false);
      const q = new OcrQueue(mockDb, mockBus, entSvc);

      await setupPdf('see doi:10.1234/test.2024 for details');
      q.enqueue(item());
      await q.processNext();

      expect(emitFn).toHaveBeenCalledTimes(1);
      const emitted = emitFn.mock.calls[0][0];
      expect(emitted.payload.dois).toBeUndefined();
    });

    it('does not emit dois when no entitlement service is provided', async () => {
      const emitFn = jest.fn();
      const mockBus = { emit: emitFn } as unknown as EventBus;
      const q = new OcrQueue(mockDb, mockBus); // no entitlementService

      await setupPdf('see doi:10.1234/test.2024 for details');
      q.enqueue(item());
      await q.processNext();

      expect(emitFn).toHaveBeenCalledTimes(1);
      const emitted = emitFn.mock.calls[0][0];
      expect(emitted.payload.dois).toBeUndefined();
    });

    it('persists dois to database when bibtex entitled', async () => {
      const entSvc = makeEntitlement(true);
      const q = new OcrQueue(mockDb, undefined, entSvc);

      await setupPdf('see doi:10.1234/test.2024 for details');
      q.enqueue(item());
      await q.processNext();

      expect(mockDb.setAttachmentDois).toHaveBeenCalledWith('att-doi', ['10.1234/test.2024']);
    });

    it('persists null dois to database when not entitled', async () => {
      const entSvc = makeEntitlement(false);
      const q = new OcrQueue(mockDb, undefined, entSvc);

      await setupPdf('see doi:10.1234/test.2024 for details');
      q.enqueue(item());
      await q.processNext();

      expect(mockDb.setAttachmentDois).toHaveBeenCalledWith('att-doi', null);
    });

    it('persists null dois to database when no entitlement service provided', async () => {
      const q = new OcrQueue(mockDb);

      await setupPdf('see doi:10.1234/test.2024 for details');
      q.enqueue(item());
      await q.processNext();

      expect(mockDb.setAttachmentDois).toHaveBeenCalledWith('att-doi', null);
    });
  });
});
