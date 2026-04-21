/**
 * Tests for PDF Storage Service
 *
 * Note: Full PDF extraction tests require integration testing with real PDF files.
 * These unit tests focus on service logic and error handling.
 */

import { PDFStorageService } from '../pdf-storage';
import type { Database, ActivityLogger } from '@notecove/shared';
import { createMockDatabaseAsReal, createMockActivityLogger } from '../../__tests__/test-utils';

describe('PDFStorageService', () => {
  let service: PDFStorageService;
  let mockDatabase: jest.Mocked<Database>;
  let mockActivityLogger: jest.Mocked<ActivityLogger>;
  let getActivityLogger: jest.Mock<ActivityLogger | undefined, [string]>;

  beforeEach(() => {
    // Create mock database
    mockDatabase = createMockDatabaseAsReal({
      getStorageDir: jest.fn(),
      upsertAttachment: jest.fn(),
      getAttachmentsByItemId: jest.fn().mockResolvedValue([]),
      markAttachmentDeleted: jest.fn(),
      deleteAttachment: jest.fn(),
    }) as jest.Mocked<Database>;

    // Create mock activity logger
    mockActivityLogger = createMockActivityLogger({
      recordActivity: jest.fn(),
    });

    getActivityLogger = jest.fn<ActivityLogger | undefined, [string]>(() => mockActivityLogger);

    // Create service instance
    service = new PDFStorageService(mockDatabase, getActivityLogger);

    // Reset all mocks
    jest.clearAllMocks();
  });

  describe('extractPDFMetadata', () => {
    it('should handle file read errors gracefully', async () => {
      const metadata = await service.extractPDFMetadata('/nonexistent/file.pdf');

      expect(metadata.pageCount).toBe(0);
      expect(metadata.title).toBeNull();
      expect(metadata.author).toBeNull();
    });

    it('should handle corrupted PDF files gracefully', async () => {
      const metadata = await service.extractPDFMetadata('/path/to/corrupted.pdf');

      // Should return safe defaults instead of throwing
      expect(metadata.pageCount).toBe(0);
      expect(metadata.title).toBeNull();
      expect(metadata.author).toBeNull();
    });
  });

  describe('storePDF', () => {
    it('should throw error for missing storage directory', async () => {
      mockDatabase.getStorageDir.mockResolvedValue(null);

      await expect(
        service.storePDF({
          itemType: 'note',
          itemId: 'note-abc',
          sdId: 'invalid-sd',
          filePath: '/test/document.pdf',
        })
      ).rejects.toThrow('Storage directory not found: invalid-sd');
    });
  });

  describe('deletePDF', () => {
    it('should mark PDF as deleted (soft delete)', async () => {
      mockDatabase.markAttachmentDeleted.mockResolvedValue(undefined);

      await service.deletePDF('attach-123');

      expect(mockDatabase.markAttachmentDeleted).toHaveBeenCalledWith('attach-123');
    });
  });

  describe('permanentlyDeletePDF', () => {
    beforeEach(() => {
      mockDatabase.deleteAttachment.mockResolvedValue(undefined);
    });

    it('should throw error for missing storage directory', async () => {
      mockDatabase.getStorageDir.mockResolvedValue(null);

      await expect(
        service.permanentlyDeletePDF('note', 'note-abc', 'invalid-sd', 'attach-123')
      ).rejects.toThrow('Storage directory not found: invalid-sd');
    });
  });

  describe('generateThumbnail', () => {
    it('should handle file errors gracefully', async () => {
      const result = await service.generateThumbnail('/nonexistent/file.pdf', '/tmp/thumbnail.png');

      // Should return false but not throw
      expect(result).toBe(false);
    });

    it('should handle invalid PDF files gracefully', async () => {
      const result = await service.generateThumbnail(
        '/path/to/corrupted.pdf',
        '/tmp/thumbnail.png'
      );

      // Should return false but not throw
      expect(result).toBe(false);
    });
  });

  describe('Service initialization', () => {
    it('should work without activity logger', () => {
      const serviceWithoutLogger = new PDFStorageService(mockDatabase);
      expect(serviceWithoutLogger).toBeDefined();
    });

    it('should work with activity logger', () => {
      const serviceWithLogger = new PDFStorageService(mockDatabase, getActivityLogger);
      expect(serviceWithLogger).toBeDefined();
    });
  });
});
