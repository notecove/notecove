/**
 * Attachment Garbage Collector Tests
 */

import { AttachmentGarbageCollector, DEFAULT_GC_CONFIG } from '../attachment-gc';
import type { AttachmentCache } from '@notecove/shared';
import { createMockDatabaseAsReal } from '../../__tests__/test-utils';

// Mock database
const mockDatabase = createMockDatabaseAsReal({
  getDeletedAttachments: jest.fn(),
  deleteAttachment: jest.fn(),
  markAttachmentDeleted: jest.fn(),
  unmarkAttachmentDeleted: jest.fn(),
});

describe('AttachmentGarbageCollector', () => {
  let gc: AttachmentGarbageCollector;

  beforeEach(() => {
    jest.clearAllMocks();
    gc = new AttachmentGarbageCollector(mockDatabase, {
      ...DEFAULT_GC_CONFIG,
      runOnStartup: false,
      intervalHours: 0,
    });
  });

  afterEach(() => {
    gc.stop();
  });

  describe('configuration', () => {
    it('uses default configuration', () => {
      const defaultGC = new AttachmentGarbageCollector(mockDatabase);
      const config = defaultGC.getConfig();

      expect(config.retentionDays).toBe(30);
      expect(config.runOnStartup).toBe(true);
      expect(config.intervalHours).toBe(24);
    });

    it('accepts custom configuration', () => {
      const customGC = new AttachmentGarbageCollector(mockDatabase, {
        retentionDays: 7,
        runOnStartup: false,
        intervalHours: 12,
      });

      const config = customGC.getConfig();
      expect(config.retentionDays).toBe(7);
      expect(config.runOnStartup).toBe(false);
      expect(config.intervalHours).toBe(12);
    });

    it('updates configuration', () => {
      gc.updateConfig({ retentionDays: 14 });

      const config = gc.getConfig();
      expect(config.retentionDays).toBe(14);
    });
  });

  describe('runGarbageCollection', () => {
    it('deletes no attachments when none are eligible', async () => {
      (mockDatabase.getDeletedAttachments as jest.Mock).mockResolvedValue([]);

      const result = await gc.runGarbageCollection();

      expect(result.deletedCount).toBe(0);
      expect(result.deletedIds).toEqual([]);
      expect(result.errors).toEqual([]);
      expect(mockDatabase.deleteAttachment).not.toHaveBeenCalled();
    });

    it('deletes eligible attachments', async () => {
      const deletedAttachments: AttachmentCache[] = [
        {
          id: 'img1',
          sdId: 'sd1',
          itemId: null,
          filename: 'test.jpg',
          mimeType: 'image/jpeg',
          type: 'image',
          size: 1000,
          created: Date.now() - 35 * 24 * 60 * 60 * 1000,
          deletedAt: Date.now() - 35 * 24 * 60 * 60 * 1000,
          width: 100,
          height: 100,
          pageCount: null,
          pdfTitle: null,
          pdfAuthor: null,
          duration: null,
          codec: null,
        },
        {
          id: 'pdf1',
          sdId: 'sd1',
          itemId: null,
          filename: 'test.pdf',
          mimeType: 'application/pdf',
          type: 'pdf',
          size: 2000,
          created: Date.now() - 35 * 24 * 60 * 60 * 1000,
          deletedAt: Date.now() - 35 * 24 * 60 * 60 * 1000,
          width: null,
          height: null,
          pageCount: 5,
          pdfTitle: 'Test PDF',
          pdfAuthor: null,
          duration: null,
          codec: null,
        },
        {
          id: 'vid1',
          sdId: 'sd1',
          itemId: null,
          filename: 'test.mp4',
          mimeType: 'video/mp4',
          type: 'video',
          size: 3000,
          created: Date.now() - 35 * 24 * 60 * 60 * 1000,
          deletedAt: Date.now() - 35 * 24 * 60 * 60 * 1000,
          width: 1920,
          height: 1080,
          pageCount: null,
          pdfTitle: null,
          pdfAuthor: null,
          duration: 120,
          codec: 'h264',
        },
      ];

      (mockDatabase.getDeletedAttachments as jest.Mock).mockResolvedValue(deletedAttachments);
      (mockDatabase.deleteAttachment as jest.Mock).mockResolvedValue(undefined);

      const result = await gc.runGarbageCollection();

      expect(result.deletedCount).toBe(3);
      expect(result.deletedIds).toContain('img1');
      expect(result.deletedIds).toContain('pdf1');
      expect(result.deletedIds).toContain('vid1');
      expect(result.errors).toEqual([]);

      expect(mockDatabase.deleteAttachment).toHaveBeenCalledTimes(3);
      expect(mockDatabase.deleteAttachment).toHaveBeenCalledWith('img1');
      expect(mockDatabase.deleteAttachment).toHaveBeenCalledWith('pdf1');
      expect(mockDatabase.deleteAttachment).toHaveBeenCalledWith('vid1');
    });

    it('handles deletion errors gracefully', async () => {
      const deletedAttachments: AttachmentCache[] = [
        {
          id: 'img1',
          sdId: 'sd1',
          itemId: null,
          filename: 'test.jpg',
          mimeType: 'image/jpeg',
          type: 'image',
          size: 1000,
          created: Date.now() - 35 * 24 * 60 * 60 * 1000,
          deletedAt: Date.now() - 35 * 24 * 60 * 60 * 1000,
          width: 100,
          height: 100,
          pageCount: null,
          pdfTitle: null,
          pdfAuthor: null,
          duration: null,
          codec: null,
        },
      ];

      (mockDatabase.getDeletedAttachments as jest.Mock).mockResolvedValue(deletedAttachments);
      (mockDatabase.deleteAttachment as jest.Mock).mockRejectedValue(new Error('Delete failed'));

      const result = await gc.runGarbageCollection();

      expect(result.deletedCount).toBe(0);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toEqual({
        attachmentId: 'img1',
        error: 'Delete failed',
      });
    });

    it('does not run concurrently', async () => {
      (mockDatabase.getDeletedAttachments as jest.Mock).mockImplementation(
        () =>
          new Promise((resolve) => {
            setTimeout(() => resolve([]), 100);
          })
      );

      const run1 = gc.runGarbageCollection();
      const run2 = gc.runGarbageCollection();

      const [result1, result2] = await Promise.all([run1, run2]);

      // First run should complete normally
      expect(result1.deletedCount).toBe(0);

      // Second run should be skipped
      expect(result2.deletedCount).toBe(0);

      // Should only call getDeletedAttachments once
      expect(mockDatabase.getDeletedAttachments).toHaveBeenCalledTimes(1);
    });
  });

  describe('lifecycle', () => {
    it('starts and stops', async () => {
      const customGC = new AttachmentGarbageCollector(mockDatabase, {
        retentionDays: 30,
        runOnStartup: false,
        intervalHours: 1,
      });

      (mockDatabase.getDeletedAttachments as jest.Mock).mockResolvedValue([]);

      await customGC.start();
      expect(customGC.isGCRunning()).toBe(false);

      customGC.stop();
    });

    it('runs on startup if configured', async () => {
      const customGC = new AttachmentGarbageCollector(mockDatabase, {
        retentionDays: 30,
        runOnStartup: true,
        intervalHours: 0,
      });

      (mockDatabase.getDeletedAttachments as jest.Mock).mockResolvedValue([]);

      await customGC.start();

      expect(mockDatabase.getDeletedAttachments).toHaveBeenCalledWith(undefined, 30);

      customGC.stop();
    });
  });
});
