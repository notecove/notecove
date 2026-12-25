/**
 * Tests for File Attachment Storage Service
 *
 * These unit tests focus on service logic and error handling.
 * Full integration tests with real file I/O are handled by e2e tests.
 */

import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { FileAttachmentStorage } from '../file-attachment-storage';
import type { Database, ActivityLogger } from '@notecove/shared';
import { createMockDatabaseAsReal, createMockActivityLogger } from '../../__tests__/test-utils';

describe('FileAttachmentStorage', () => {
  let service: FileAttachmentStorage;
  let mockDatabase: jest.Mocked<Database>;
  let mockActivityLogger: jest.Mocked<ActivityLogger>;
  let getActivityLogger: jest.Mock<ActivityLogger | undefined, [string]>;

  beforeEach(() => {
    mockDatabase = createMockDatabaseAsReal({
      getStorageDir: jest.fn(),
      upsertAttachment: jest.fn(),
      getAttachmentsByItemId: jest.fn().mockResolvedValue([]),
      markAttachmentDeleted: jest.fn(),
      deleteAttachment: jest.fn(),
      getAttachment: jest.fn(),
    }) as jest.Mocked<Database>;

    mockActivityLogger = createMockActivityLogger({
      recordActivity: jest.fn(),
    });

    getActivityLogger = jest.fn<ActivityLogger | undefined, [string]>(() => mockActivityLogger);

    service = new FileAttachmentStorage(mockDatabase, getActivityLogger);

    jest.clearAllMocks();
  });

  describe('Service initialization', () => {
    it('should work without activity logger', () => {
      const serviceWithoutLogger = new FileAttachmentStorage(mockDatabase);
      expect(serviceWithoutLogger).toBeDefined();
    });

    it('should work with activity logger', () => {
      const serviceWithLogger = new FileAttachmentStorage(mockDatabase, getActivityLogger);
      expect(serviceWithLogger).toBeDefined();
    });
  });

  describe('storeFile', () => {
    it('should throw error for missing storage directory', async () => {
      mockDatabase.getStorageDir.mockResolvedValue(null);

      await expect(
        service.storeFile({
          itemType: 'note',
          itemId: 'note-abc',
          sdId: 'invalid-sd',
          filePath: '/test/document.docx',
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        })
      ).rejects.toThrow('Storage directory not found: invalid-sd');
    });

    it('should record media-channel activity when itemType is channel (gh#131)', async () => {
      const sdRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-file-attach-'));
      const sourcePath = path.join(sdRoot, 'readme.txt');
      await fs.writeFile(sourcePath, 'hello world');

      mockDatabase.getStorageDir.mockResolvedValue({
        id: 'sd-123',
        path: sdRoot,
        name: 'Test SD',
        uuid: null,
        created: Date.now(),
        isActive: true,
      });
      mockDatabase.upsertAttachment.mockResolvedValue(undefined);

      try {
        await service.storeFile({
          itemType: 'channel',
          itemId: 'channel-abc',
          sdId: 'sd-123',
          filePath: sourcePath,
          mimeType: 'text/plain',
        });
      } finally {
        await fs.rm(sdRoot, { recursive: true, force: true });
      }

      expect(mockActivityLogger.recordMediaActivity).toHaveBeenCalledWith(
        'media-channel',
        'channel-abc',
        expect.any(String)
      );
    });

    it('should throw error for blocked file extensions (.exe)', async () => {
      mockDatabase.getStorageDir.mockResolvedValue({
        id: 'sd-123',
        path: '/test/sd',
        name: 'Test SD',
        uuid: null,
        created: Date.now(),
        isActive: true,
      });

      await expect(
        service.storeFile({
          itemType: 'note',
          itemId: 'note-abc',
          sdId: 'sd-123',
          filePath: '/test/malware.exe',
          mimeType: 'application/octet-stream',
        })
      ).rejects.toThrow('Blocked file type: .exe');
    });

    it('should throw error for blocked file extensions (.sh)', async () => {
      mockDatabase.getStorageDir.mockResolvedValue({
        id: 'sd-123',
        path: '/test/sd',
        name: 'Test SD',
        uuid: null,
        created: Date.now(),
        isActive: true,
      });

      await expect(
        service.storeFile({
          itemType: 'note',
          itemId: 'note-abc',
          sdId: 'sd-123',
          filePath: '/test/script.sh',
          mimeType: 'application/x-sh',
        })
      ).rejects.toThrow('Blocked file type: .sh');
    });

    it('should throw error for blocked macOS app bundles (.app)', async () => {
      mockDatabase.getStorageDir.mockResolvedValue({
        id: 'sd-123',
        path: '/test/sd',
        name: 'Test SD',
        uuid: null,
        created: Date.now(),
        isActive: true,
      });

      await expect(
        service.storeFile({
          itemType: 'note',
          itemId: 'note-abc',
          sdId: 'sd-123',
          filePath: '/test/BadApp.app',
          mimeType: 'application/octet-stream',
        })
      ).rejects.toThrow('Blocked file type: .app');
    });

    it('should throw error for blocked extensions case-insensitively (.EXE)', async () => {
      mockDatabase.getStorageDir.mockResolvedValue({
        id: 'sd-123',
        path: '/test/sd',
        name: 'Test SD',
        uuid: null,
        created: Date.now(),
        isActive: true,
      });

      await expect(
        service.storeFile({
          itemType: 'note',
          itemId: 'note-abc',
          sdId: 'sd-123',
          filePath: '/test/MALWARE.EXE',
          mimeType: 'application/octet-stream',
        })
      ).rejects.toThrow('Blocked file type: .exe');
    });
  });

  describe('deleteFile', () => {
    it('should mark file as deleted (soft delete)', async () => {
      mockDatabase.markAttachmentDeleted.mockResolvedValue(undefined);

      await service.deleteFile('attach-123');

      expect(mockDatabase.markAttachmentDeleted).toHaveBeenCalledWith('attach-123');
    });
  });

  describe('permanentlyDeleteFile', () => {
    beforeEach(() => {
      mockDatabase.deleteAttachment.mockResolvedValue(undefined);
    });

    it('should handle missing attachment gracefully', async () => {
      mockDatabase.getAttachment.mockResolvedValue(null);

      await service.permanentlyDeleteFile('note', 'note-abc', 'sd-123', 'attach-123');

      expect(mockDatabase.deleteAttachment).not.toHaveBeenCalled();
    });

    it('should throw error for missing storage directory', async () => {
      mockDatabase.getAttachment.mockResolvedValue({
        id: 'attach-123',
        sdId: 'sd-123',
        itemId: null,
        type: 'file',
        mimeType: 'application/zip',
        filename: 'archive.zip',
        size: 12345,
        created: Date.now(),
        deletedAt: null,
        width: null,
        height: null,
        pageCount: null,
        pdfTitle: null,
        pdfAuthor: null,
        duration: null,
        codec: null,
      });
      mockDatabase.getStorageDir.mockResolvedValue(null);

      await expect(
        service.permanentlyDeleteFile('note', 'note-abc', 'invalid-sd', 'attach-123')
      ).rejects.toThrow('Storage directory not found: invalid-sd');
    });
  });
});
