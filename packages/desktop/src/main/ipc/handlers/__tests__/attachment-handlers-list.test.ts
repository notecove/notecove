/**
 * Tests for attachment:listForNote IPC handler
 */

import type { HandlerContext } from '../types';
import type { Database, AttachmentCache } from '@notecove/shared';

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

jest.mock('../../../services/file-attachment-storage');
jest.mock('../../../storage/node-fs-adapter');

import { registerAttachmentHandlers, unregisterAttachmentHandlers } from '../attachment-handlers';
import { ipcMain } from 'electron';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;

function getListForNoteHandler() {
  registerAttachmentHandlers(mockContext);
  const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
    string,
    (...args: unknown[]) => unknown,
  ][];
  const call = calls.find(([channel]) => channel === 'attachment:listForNote');
  if (!call) throw new Error('attachment:listForNote handler not registered');
  return call[1] as (
    event: null,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string
  ) => Promise<AttachmentCache[]>;
}

let mockContext: HandlerContext;
let mockDatabase: jest.Mocked<Database>;

beforeEach(() => {
  mockDatabase = {
    getAttachmentsByItemId: jest.fn().mockResolvedValue([]),
  } as unknown as jest.Mocked<Database>;

  mockContext = {
    database: mockDatabase,
  } as unknown as HandlerContext;

  jest.clearAllMocks();
});

describe('attachment:listForNote registration', () => {
  it('registers the handler', () => {
    registerAttachmentHandlers(mockContext);
    expect(mockIpcMain.handle).toHaveBeenCalledWith(
      'attachment:listForNote',
      expect.any(Function)
    );
  });

  it('unregisters the handler', () => {
    unregisterAttachmentHandlers();
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('attachment:listForNote');
  });

  it('total handler count is 30', () => {
    registerAttachmentHandlers(mockContext);
    // 6 legacy + 8 PDF + 6 video + 5 file + 1 getAttachment + 3 DOI/OCR + 1 listForNote = 30
    expect(mockIpcMain.handle).toHaveBeenCalledTimes(30);
  });

  it('total unregister count is 30', () => {
    unregisterAttachmentHandlers();
    expect(mockIpcMain.removeHandler).toHaveBeenCalledTimes(30);
  });
});

describe('attachment:listForNote handler', () => {
  const NOTE_ID = 'note-abc123';
  const SD_ID = 'sd-test';

  it('returns empty array when no attachments', async () => {
    mockDatabase.getAttachmentsByItemId.mockResolvedValue([]);
    const handler = getListForNoteHandler();
    const result = await handler(null, 'note', NOTE_ID, SD_ID);
    expect(result).toEqual([]);
    expect(mockDatabase.getAttachmentsByItemId).toHaveBeenCalledWith(NOTE_ID, SD_ID);
  });

  it('returns attachments for the given note', async () => {
    const attachments: AttachmentCache[] = [
      {
        id: 'img1',
        sdId: SD_ID,
        itemId: NOTE_ID,
        filename: 'photo.jpg',
        mimeType: 'image/jpeg',
        type: 'image',
        size: 12345,
        created: 1700000000000,
        deletedAt: null,
        width: 800,
        height: 600,
        pageCount: null,
        pdfTitle: null,
        pdfAuthor: null,
        duration: null,
        codec: null,
      },
      {
        id: 'pdf1',
        sdId: SD_ID,
        itemId: NOTE_ID,
        filename: 'report.pdf',
        mimeType: 'application/pdf',
        type: 'pdf',
        size: 54321,
        created: 1700000001000,
        deletedAt: null,
        width: null,
        height: null,
        pageCount: 3,
        pdfTitle: 'Report',
        pdfAuthor: null,
        duration: null,
        codec: null,
      },
    ];

    mockDatabase.getAttachmentsByItemId.mockResolvedValue(attachments);
    const handler = getListForNoteHandler();
    const result = await handler(null, 'note', NOTE_ID, SD_ID);

    expect(result).toHaveLength(2);
    expect(result[0]?.id).toBe('img1');
    expect(result[1]?.id).toBe('pdf1');
  });

  it('forwards itemType=task correctly', async () => {
    const TASK_ID = 'task-xyz';
    mockDatabase.getAttachmentsByItemId.mockResolvedValue([]);
    const handler = getListForNoteHandler();
    await handler(null, 'task', TASK_ID, SD_ID);
    expect(mockDatabase.getAttachmentsByItemId).toHaveBeenCalledWith(TASK_ID, SD_ID);
  });

  it('propagates database errors', async () => {
    mockDatabase.getAttachmentsByItemId.mockRejectedValue(new Error('DB error'));
    const handler = getListForNoteHandler();
    await expect(handler(null, 'note', NOTE_ID, SD_ID)).rejects.toThrow('DB error');
  });
});
