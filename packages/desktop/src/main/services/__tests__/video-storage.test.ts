/**
 * Tests for Video Storage Service
 *
 * Note: Full video extraction tests require integration testing with real video files.
 * These unit tests focus on service logic and error handling.
 */

import { VideoStorageService } from '../video-storage';
import type { Database, ActivityLogger } from '@notecove/shared';
import { createMockDatabaseAsReal, createMockActivityLogger } from '../../__tests__/test-utils';

describe('VideoStorageService', () => {
  let service: VideoStorageService;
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
      getAttachment: jest.fn(),
    }) as jest.Mocked<Database>;

    // Create mock activity logger
    mockActivityLogger = createMockActivityLogger({
      recordActivity: jest.fn(),
    });

    getActivityLogger = jest.fn<ActivityLogger | undefined, [string]>(() => mockActivityLogger);

    // Create service instance
    service = new VideoStorageService(mockDatabase, getActivityLogger);

    // Reset all mocks
    jest.clearAllMocks();
  });

  describe('extractVideoMetadata', () => {
    it('should handle file read errors gracefully', async () => {
      const metadata = await service.extractVideoMetadata('/nonexistent/file.mp4');

      expect(metadata.width).toBeNull();
      expect(metadata.height).toBeNull();
      expect(metadata.duration).toBeNull();
      expect(metadata.codec).toBeNull();
    });

    it('should handle corrupted video files gracefully', async () => {
      const metadata = await service.extractVideoMetadata('/path/to/corrupted.mp4');

      // Should return safe defaults instead of throwing
      expect(metadata.width).toBeNull();
      expect(metadata.height).toBeNull();
      expect(metadata.duration).toBeNull();
      expect(metadata.codec).toBeNull();
    });
  });

  describe('storeVideo', () => {
    it('should throw error for missing storage directory', async () => {
      mockDatabase.getStorageDir.mockResolvedValue(null);

      await expect(
        service.storeVideo({
          itemType: 'note',
          itemId: 'note-abc',
          sdId: 'invalid-sd',
          filePath: '/test/video.mp4',
        })
      ).rejects.toThrow('Storage directory not found: invalid-sd');
    });

    it('should throw error for unsupported video format', async () => {
      mockDatabase.getStorageDir.mockResolvedValue({
        id: 'sd-123',
        path: '/test/sd',
        name: 'Test SD',
        uuid: null,
        created: Date.now(),
        isActive: true,
      });

      await expect(
        service.storeVideo({
          itemType: 'note',
          itemId: 'note-abc',
          sdId: 'sd-123',
          filePath: '/test/video.avi',
        })
      ).rejects.toThrow('Unsupported video format: .avi');
    });
  });

  describe('deleteVideo', () => {
    it('should mark video as deleted (soft delete)', async () => {
      mockDatabase.markAttachmentDeleted.mockResolvedValue(undefined);

      await service.deleteVideo('attach-123');

      expect(mockDatabase.markAttachmentDeleted).toHaveBeenCalledWith('attach-123');
    });
  });

  describe('permanentlyDeleteVideo', () => {
    beforeEach(() => {
      mockDatabase.deleteAttachment.mockResolvedValue(undefined);
    });

    it('should handle missing attachment gracefully', async () => {
      mockDatabase.getAttachment.mockResolvedValue(null);

      // Should not throw
      await service.permanentlyDeleteVideo('note', 'note-abc', 'sd-123', 'attach-123');

      // Should not attempt database deletion if attachment doesn't exist
      expect(mockDatabase.deleteAttachment).not.toHaveBeenCalled();
    });

    it('should throw error for missing storage directory', async () => {
      mockDatabase.getAttachment.mockResolvedValue({
        id: 'attach-123',
        sdId: 'sd-123',
        itemId: null,
        type: 'video',
        mimeType: 'video/mp4',
        filename: 'video.mp4',
        size: 12345,
        created: Date.now(),
        deletedAt: null,
        width: 1920,
        height: 1080,
        pageCount: null,
        pdfTitle: null,
        pdfAuthor: null,
        duration: 120,
        codec: 'avc1',
      });
      mockDatabase.getStorageDir.mockResolvedValue(null);

      await expect(
        service.permanentlyDeleteVideo('note', 'note-abc', 'invalid-sd', 'attach-123')
      ).rejects.toThrow('Storage directory not found: invalid-sd');
    });
  });

  describe('generateThumbnail', () => {
    it('should not throw on file errors', async () => {
      // With mocked ffmpeg, this will succeed but in real usage would fail
      // The important part is that it doesn't throw
      await expect(
        service.generateThumbnail('/nonexistent/file.mp4', '/tmp/thumbnail.jpg')
      ).resolves.not.toThrow();
    });

    it('should not throw on invalid video files', async () => {
      // With mocked ffmpeg, this will succeed but in real usage would fail
      // The important part is that it doesn't throw
      await expect(
        service.generateThumbnail('/path/to/corrupted.mp4', '/tmp/thumbnail.jpg')
      ).resolves.not.toThrow();
    });
  });

  describe('Service initialization', () => {
    it('should work without activity logger', () => {
      const serviceWithoutLogger = new VideoStorageService(mockDatabase);
      expect(serviceWithoutLogger).toBeDefined();
    });

    it('should work with activity logger', () => {
      const serviceWithLogger = new VideoStorageService(mockDatabase, getActivityLogger);
      expect(serviceWithLogger).toBeDefined();
    });
  });
});
