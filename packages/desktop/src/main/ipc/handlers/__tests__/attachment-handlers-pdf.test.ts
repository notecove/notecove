/**
 * Tests for PDF Attachment IPC Handlers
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

// Mock PDFStorageService
jest.mock('../../../services/pdf-storage');

// Mock NodeFileSystemAdapter
jest.mock('../../../storage/node-fs-adapter');

// Mock fs/promises for disk-discovery stat calls
jest.mock('fs/promises');

// Import after mocks are set up
import { registerAttachmentHandlers, unregisterAttachmentHandlers } from '../attachment-handlers';
import { ipcMain } from 'electron';
import { NodeFileSystemAdapter } from '../../../storage/node-fs-adapter';
import * as fsMock from 'fs/promises';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;

describe('PDF Attachment IPC Handlers', () => {
  let mockContext: HandlerContext;
  let mockDatabase: jest.Mocked<Database>;
  let mockActivityLogger: jest.Mocked<ActivityLogger>;
  let getActivityLogger: jest.Mock<ActivityLogger | undefined, [string]>;

  beforeEach(() => {
    // Create mock database
    mockDatabase = {
      getStorageDir: jest.fn(),
      getAttachment: jest.fn(),
      getAttachmentsByItemId: jest.fn().mockResolvedValue([]),
      upsertAttachment: jest.fn(),
      markAttachmentDeleted: jest.fn(),
    } as unknown as jest.Mocked<Database>;

    // Create mock context
    mockContext = {
      database: mockDatabase,
    } as unknown as HandlerContext;

    // Create mock activity logger
    mockActivityLogger = {
      recordActivity: jest.fn(),
    } as unknown as jest.Mocked<ActivityLogger>;

    getActivityLogger = jest.fn<ActivityLogger | undefined, [string]>(() => mockActivityLogger);

    // Reset all mocks
    jest.clearAllMocks();
  });

  describe('registerAttachmentHandlers', () => {
    it('should register PDF IPC handlers', () => {
      registerAttachmentHandlers(mockContext, getActivityLogger);

      // Verify PDF handlers were registered
      expect(mockIpcMain.handle).toHaveBeenCalledWith('attachment:addPdf', expect.any(Function));
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:pickAndAddPdf',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:getPdfPath',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith('attachment:exportPdf', expect.any(Function));
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'attachment:getThumbnailPath',
        expect.any(Function)
      );
      expect(mockIpcMain.handle).toHaveBeenCalledWith('attachment:deletePdf', expect.any(Function));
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
      expect(mockIpcMain.handle).toHaveBeenCalledWith('attachment:delete', expect.any(Function));
      expect(mockIpcMain.handle).toHaveBeenCalledWith('attachment:list', expect.any(Function));
      expect(mockIpcMain.handle).toHaveBeenCalledWith('attachment:exists', expect.any(Function));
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
    it('should register all handlers (legacy + PDF + video + file)', () => {
      registerAttachmentHandlers(mockContext, getActivityLogger);

      // 6 legacy + 8 PDF + 6 video + 5 file + 1 getAttachment + 3 DOI/OCR + 1 listForNote = 30 total
      expect(mockIpcMain.handle).toHaveBeenCalledTimes(30);
    });

    it('should unregister all handlers (legacy + PDF + video + file)', () => {
      unregisterAttachmentHandlers();

      // 6 legacy + 8 PDF + 6 video + 5 file + 1 getAttachment + 3 DOI/OCR + 1 listForNote = 30 total
      expect(mockIpcMain.removeHandler).toHaveBeenCalledTimes(30);
    });
  });

  describe('handleGetPdfPath — disk-discovery fallback', () => {
    /**
     * Extracts the registered handler for 'attachment:getPdfPath' from mock ipcMain.
     * Registers all handlers and finds the one matching the given channel.
     */
    function getPdfPathHandler() {
      registerAttachmentHandlers(mockContext, getActivityLogger);
      const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
        string,
        (...args: unknown[]) => unknown,
      ][];
      const call = calls.find(([channel]) => channel === 'attachment:getPdfPath');
      if (!call) throw new Error('attachment:getPdfPath handler not registered');
      return call[1] as (
        event: null,
        itemType: 'note' | 'task',
        itemId: string,
        sdId: string,
        attachmentId: string
      ) => Promise<string | null>;
    }

    const SD_ID = 'sd-test';
    const NOTE_ID = 'noteabc123';
    const ATTACHMENT_ID = 'att456';
    const SD_PATH = '/sync/mysd';

    // Helper to configure NodeFileSystemAdapter mock instance
    function configureFsAdapter({
      joinPathImpl,
      existsResult,
    }: {
      joinPathImpl?: (...parts: string[]) => string;
      existsResult: boolean;
    }) {
      const MockAdapter = NodeFileSystemAdapter as jest.MockedClass<typeof NodeFileSystemAdapter>;
      const mockInstance = {
        joinPath: jest.fn(joinPathImpl ?? ((...parts: string[]) => parts.join('/'))),
        exists: jest.fn().mockResolvedValue(existsResult),
        stat: jest.fn(),
        readFile: jest.fn(),
        writeFile: jest.fn(),
        mkdir: jest.fn(),
        readdir: jest.fn(),
        unlink: jest.fn(),
        rename: jest.fn(),
      };
      MockAdapter.mockImplementation(() => mockInstance as unknown as NodeFileSystemAdapter);
      return mockInstance;
    }

    beforeEach(() => {
      jest.clearAllMocks();
      mockDatabase.getStorageDir.mockResolvedValue({
        id: SD_ID,
        path: SD_PATH,
        name: 'Test SD',
      } as never);
    });

    it('returns path when attachment is in DB and file exists on disk', async () => {
      mockDatabase.getAttachment.mockResolvedValue({
        id: ATTACHMENT_ID,
        type: 'pdf',
        sdId: SD_ID,
      } as never);
      configureFsAdapter({ existsResult: true });

      const handler = getPdfPathHandler();
      const result = await handler(null, 'note', NOTE_ID, SD_ID, ATTACHMENT_ID);

      expect(result).not.toBeNull();
      expect(result).toContain(ATTACHMENT_ID);
    });

    it('returns null when attachment is in DB but file does not exist on disk', async () => {
      mockDatabase.getAttachment.mockResolvedValue({
        id: ATTACHMENT_ID,
        type: 'pdf',
        sdId: SD_ID,
      } as never);
      configureFsAdapter({ existsResult: false });

      const handler = getPdfPathHandler();
      const result = await handler(null, 'note', NOTE_ID, SD_ID, ATTACHMENT_ID);

      expect(result).toBeNull();
    });

    it('returns null when attachment is not in DB and not on disk', async () => {
      mockDatabase.getAttachment.mockResolvedValue(null);
      configureFsAdapter({ existsResult: false });

      const handler = getPdfPathHandler();
      const result = await handler(null, 'note', NOTE_ID, SD_ID, ATTACHMENT_ID);

      expect(result).toBeNull();
      expect(mockDatabase.upsertAttachment).not.toHaveBeenCalled();
    });

    it('disk-discovery: registers attachment in DB and returns path when file found on disk but not in DB', async () => {
      // Regression test: PDFs synced from another machine exist on disk but have no local DB record.
      // handleGetPdfPath must fall back to disk, register the attachment, and return the path.
      mockDatabase.getAttachment.mockResolvedValue(null);
      mockDatabase.upsertAttachment.mockResolvedValue(undefined);
      configureFsAdapter({ existsResult: true });
      (fsMock.stat as jest.Mock).mockResolvedValue({ size: 12345, ctimeMs: 1700000000000 });

      const handler = getPdfPathHandler();
      const result = await handler(null, 'note', NOTE_ID, SD_ID, ATTACHMENT_ID);

      expect(result).not.toBeNull();
      expect(result).toContain(ATTACHMENT_ID);
      expect(mockDatabase.upsertAttachment).toHaveBeenCalledWith(
        expect.objectContaining({
          id: ATTACHMENT_ID,
          sdId: SD_ID,
          type: 'pdf',
          mimeType: 'application/pdf',
          deletedAt: null,
        })
      );
    });

    it('disk-discovery: still returns path even if DB registration fails', async () => {
      mockDatabase.getAttachment.mockResolvedValue(null);
      mockDatabase.upsertAttachment.mockRejectedValue(new Error('DB write failed'));
      configureFsAdapter({ existsResult: true });
      (fsMock.stat as jest.Mock).mockResolvedValue({ size: 12345, ctimeMs: 1700000000000 });

      const handler = getPdfPathHandler();
      const result = await handler(null, 'note', NOTE_ID, SD_ID, ATTACHMENT_ID);

      // Should still return the path despite registration failure
      expect(result).not.toBeNull();
    });

    it('returns path when the .pdf exists on disk even if the DB row has a non-pdf type', async () => {
      // Regression (NOTE-x1z): a stale/incorrect DB attachment row whose `type` is not 'pdf'
      // must NOT block serving a PDF that physically exists on disk. Previously the strict
      // type guard returned null here, breaking preview, export, and Open-in-System-Viewer
      // for a file the user could see in the SD.
      mockDatabase.getAttachment.mockResolvedValue({
        id: ATTACHMENT_ID,
        type: 'file', // wrong/stale type
        sdId: SD_ID,
      } as never);
      configureFsAdapter({ existsResult: true });

      const handler = getPdfPathHandler();
      const result = await handler(null, 'note', NOTE_ID, SD_ID, ATTACHMENT_ID);

      expect(result).not.toBeNull();
      expect(result).toContain(ATTACHMENT_ID);
    });
  });
});
