/**
 * Tests for PDF Attachment IPC Handlers
 */

import { describe, it, expect, beforeEach, jest } from '@jest/globals';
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

// Mock PDFStorageService
jest.mock('../../../services/pdf-storage');

// Mock NodeFileSystemAdapter
jest.mock('../../../storage/node-fs-adapter');

// Import after mocks are set up
import { registerAttachmentHandlers, unregisterAttachmentHandlers } from '../attachment-handlers';
import { ipcMain } from 'electron';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;

describe('PDF Attachment IPC Handlers', () => {
  let mockContext: HandlerContext;
  let mockDatabase: jest.Mocked<Database>;
  let mockActivityLogger: jest.Mocked<ActivityLogger>;
  let getActivityLogger: jest.Mock<(sdId: string) => ActivityLogger | undefined>;

  beforeEach(() => {
    // Create mock database
    mockDatabase = {
      getStorageDir: jest.fn(),
      getAttachment: jest.fn(),
      markAttachmentDeleted: jest.fn(),
    } as unknown as jest.Mocked<Database>;

    // Create mock context
    mockContext = {
      database: mockDatabase,
    } as HandlerContext;

    // Create mock activity logger
    mockActivityLogger = {
      recordActivity: jest.fn(),
    } as unknown as jest.Mocked<ActivityLogger>;

    getActivityLogger = jest.fn(() => mockActivityLogger);

    // Reset all mocks
    jest.clearAllMocks();
  });

  describe('registerAttachmentHandlers', () => {
    it('should register PDF IPC handlers', () => {
      registerAttachmentHandlers(mockContext, getActivityLogger);

      // Verify PDF handlers were registered
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:addPdf',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:pickAndAddPdf',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:getPdfPath',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:exportPdf',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:getThumbnailPath',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:deletePdf',
        expect.any(Function)
      );
    });

    it('should register legacy attachment handlers', () => {
      registerAttachmentHandlers(mockContext, getActivityLogger);

      // Verify legacy handlers were also registered
      expect(mockIpcMain.handle).toHaveBeenCalledWith('attachment:save', expect.any(Function));
      expect(mockIpcMain.handle).toHaveBeenCalledWith('attachment:read', expect.any(Function));
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:readMetadata',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:delete',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith('attachment:list', expect.any(Function));
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:exists',
        expect.any(Function)
      );
    });
  });

  describe('unregisterAttachmentHandlers', () => {
    it('should unregister PDF IPC handlers', () => {
      unregisterAttachmentHandlers();

      // Verify PDF handlers were unregistered
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:addPdf');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:pickAndAddPdf');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:getPdfPath');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:exportPdf');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:getThumbnailPath');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:deletePdf');
    });

    it('should unregister legacy attachment handlers', () => {
      unregisterAttachmentHandlers();

      // Verify legacy handlers were also unregistered
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:save');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:read');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:readMetadata');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:delete');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:list');
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:exists');
    });
  });

  describe('Handler registration count', () => {
    it('should register all handlers (legacy + PDF)', () => {
      registerAttachmentHandlers(mockContext, getActivityLogger);

      // 6 legacy handlers + 6 PDF handlers = 12 total
      expect(mockIpcMain.handle).toHaveBeenCalledTimes(12);
    });

    it('should unregister all handlers (legacy + PDF)', () => {
      unregisterAttachmentHandlers();

      // 6 legacy handlers + 6 PDF handlers = 12 total
      expect(mockIpcMain.removeHandler).toHaveBeenCalledTimes(12);
    });
  });
});
