/**
 * Tests for File Attachment IPC Handlers
 */

import type { HandlerContext } from '../types';
import type { Database, ActivityLogger } from '@notecove/shared';

// Mock electron before importing handlers
jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
  dialog: {
    showOpenDialog: jest.fn(),
    showSaveDialog: jest.fn(),
  },
}));

// Mock FileAttachmentStorage
jest.mock('../../../services/file-attachment-storage');

// Mock NodeFileSystemAdapter
jest.mock('../../../storage/node-fs-adapter');

// Mock fs/promises for stat calls
jest.mock('fs/promises', () => ({
  stat: jest.fn(),
  readFile: jest.fn(),
  writeFile: jest.fn(),
  mkdir: jest.fn(),
  copyFile: jest.fn(),
}));

// Import after mocks are set up
import { registerAttachmentHandlers, unregisterAttachmentHandlers } from '../attachment-handlers';
import { ipcMain, dialog } from 'electron';
import * as fs from 'fs/promises';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;
const mockDialog = dialog as jest.Mocked<typeof dialog>;
const mockFs = fs as jest.Mocked<typeof fs>;

describe('File Attachment IPC Handlers', () => {
  let mockContext: HandlerContext;
  let mockDatabase: jest.Mocked<Database>;
  let mockActivityLogger: jest.Mocked<ActivityLogger>;
  let getActivityLogger: jest.Mock<ActivityLogger | undefined, [string]>;

  beforeEach(() => {
    mockDatabase = {
      getStorageDir: jest.fn(),
      getAttachment: jest.fn(),
      getAttachmentsByItemId: jest.fn().mockResolvedValue([]),
      upsertAttachment: jest.fn(),
      markAttachmentDeleted: jest.fn(),
    } as unknown as jest.Mocked<Database>;

    mockContext = {
      database: mockDatabase,
      configManager: {
        getFileSizeSettings: jest.fn().mockResolvedValue({ warnMB: 100, maxMB: 500 }),
      },
    } as unknown as HandlerContext;

    mockActivityLogger = {
      recordActivity: jest.fn(),
      recordMediaActivity: jest.fn(),
    } as unknown as jest.Mocked<ActivityLogger>;

    getActivityLogger = jest.fn<ActivityLogger | undefined, [string]>(() => mockActivityLogger);

    jest.clearAllMocks();
  });

  describe('registerAttachmentHandlers', () => {
    it('should register file attachment IPC handlers', () => {
      registerAttachmentHandlers(mockContext, getActivityLogger);

      expect(mockIpcMain.handle).toHaveBeenCalledWith('attachment:addFile', expect.any(Function));
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:pickAndAddFile',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:getFilePath',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:exportFile',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:deleteFile',
        expect.any(Function)
      );
    });
  });

  describe('unregisterAttachmentHandlers', () => {
    it('should unregister file attachment IPC handlers', () => {
      unregisterAttachmentHandlers();

      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:addFile');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:pickAndAddFile');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:getFilePath');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:exportFile');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:deleteFile');
    });
  });

  describe('Handler registration count', () => {
    it('should register all handlers (legacy + PDF + video + file)', () => {
      registerAttachmentHandlers(mockContext, getActivityLogger);

      // 6 legacy + 8 PDF + 6 video + 5 file + 1 getAttachment + 3 DOI/OCR + 1 listForItem = 30 total
      expect(mockIpcMain.handle).toHaveBeenCalledTimes(30);
    });

    it('should unregister all handlers (legacy + PDF + video + file)', () => {
      unregisterAttachmentHandlers();

      // 6 legacy + 8 PDF + 6 video + 5 file + 1 getAttachment + 3 DOI/OCR + 1 listForItem = 30 total
      expect(mockIpcMain.removeHandler).toHaveBeenCalledTimes(30);
    });
  });

  describe('handleDeleteFile', () => {
    function getDeleteFileHandler() {
      registerAttachmentHandlers(mockContext, getActivityLogger);
      const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
        string,
        (...args: unknown[]) => unknown,
      ][];
      const call = calls.find(([channel]) => channel === 'attachment:deleteFile');
      if (!call) throw new Error('attachment:deleteFile handler not registered');
      return call[1] as (event: null, attachmentId: string) => Promise<void>;
    }

    it('should call deleteFile on the storage service', async () => {
      const { FileAttachmentStorage } = await import('../../../services/file-attachment-storage');
      const MockStorage = FileAttachmentStorage as jest.MockedClass<typeof FileAttachmentStorage>;
      const mockDeleteFile = jest.fn().mockResolvedValue(undefined);
      MockStorage.mockImplementation(
        () =>
          ({
            deleteFile: mockDeleteFile,
          }) as unknown as InstanceType<typeof FileAttachmentStorage>
      );

      const handler = getDeleteFileHandler();
      await handler(null, 'attach-123');

      expect(mockDeleteFile).toHaveBeenCalledWith('attach-123');
    });
  });

  describe('MIME type detection', () => {
    function getHandler(channel: string) {
      registerAttachmentHandlers(mockContext, getActivityLogger);
      const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
        string,
        (...args: unknown[]) => unknown,
      ][];
      const call = calls.find(([ch]) => ch === channel);
      if (!call) throw new Error(`${channel} handler not registered`);
      return call[1];
    }

    // Capture the storeFile mock so we can assert on the arguments it received
    let mockStoreFile: jest.Mock;

    beforeEach(async () => {
      // Mock fs.stat to return a small file (1 KB)
      mockFs.stat.mockResolvedValue({ size: 1024 } as ReturnType<typeof fs.stat> extends Promise<
        infer T
      >
        ? T
        : never);

      mockStoreFile = jest.fn().mockResolvedValue({
        attachmentId: 'test-attach-id',
        filename: 'test.md',
        metadataFilename: 'test-attach-id.meta.json',
        mimeType: 'text/markdown',
        size: 1024,
      });

      const { FileAttachmentStorage } = await import('../../../services/file-attachment-storage');
      const MockStorage = FileAttachmentStorage as jest.MockedClass<typeof FileAttachmentStorage>;
      MockStorage.mockImplementation(
        () =>
          ({ storeFile: mockStoreFile }) as unknown as InstanceType<typeof FileAttachmentStorage>
      );
    });

    it('handlePickAndAddFile: .md file should pass mimeType text/markdown to storeFile', async () => {
      mockDialog.showOpenDialog.mockResolvedValue({
        canceled: false,
        filePaths: ['/Users/test/document.md'],
      });

      const handler = getHandler('attachment:pickAndAddFile') as (
        event: null,
        itemType: 'note' | 'task',
        itemId: string,
        sdId: string
      ) => Promise<unknown>;

      await handler(null, 'note', 'note-abc', 'sd-123');

      expect(mockStoreFile).toHaveBeenCalledWith(
        expect.objectContaining({ mimeType: 'text/markdown' })
      );
    });

    it('handleAddFile: .md file with empty mimeType should pass mimeType text/markdown to storeFile', async () => {
      const handler = getHandler('attachment:addFile') as (
        event: null,
        itemType: 'note' | 'task',
        itemId: string,
        sdId: string,
        filePath: string,
        mimeType: string
      ) => Promise<unknown>;

      // Pass empty mimeType to trigger extension-based fallback
      await handler(null, 'note', 'note-abc', 'sd-123', '/Users/test/document.md', '');

      expect(mockStoreFile).toHaveBeenCalledWith(
        expect.objectContaining({ mimeType: 'text/markdown' })
      );
    });
  });
});
