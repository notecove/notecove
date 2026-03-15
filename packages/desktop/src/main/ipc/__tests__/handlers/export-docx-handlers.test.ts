/**
 * DOCX Export Handler Tests
 *
 * Tests for export:noteToDocx and export:notesToDocx IPC handlers.
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  invokeHandler,
  type AllMocks,
} from './test-utils';

const mockShowSaveDialog = jest.fn();
const mockShowOpenDialog = jest.fn();
const mockShowMessageBox = jest.fn();

/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('electron', () => ({
  ipcMain: require('./test-utils').createMockIpcMain(),
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
    fromWebContents: jest.fn(() => ({ id: 1 })),
    getFocusedWindow: jest.fn(() => ({ id: 1 })),
  },
  dialog: {
    showSaveDialog: (...args: unknown[]) => mockShowSaveDialog(...args),
    showOpenDialog: (...args: unknown[]) => mockShowOpenDialog(...args),
    showMessageBox: (...args: unknown[]) => mockShowMessageBox(...args),
  },
  app: {
    getPath: jest.fn((name: string) => (name === 'userData' ? '/mock/user/data' : `/mock/${name}`)),
  },
}));

jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn((): string => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));
jest.mock('uuid', () => ({
  v4: jest.fn((): string => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));
/* eslint-enable @typescript-eslint/no-require-imports */

const mockWriteFile = jest.fn().mockResolvedValue(undefined);
const mockMkdir = jest.fn().mockResolvedValue(undefined);
const mockAccess = jest.fn().mockRejectedValue({ code: 'ENOENT' });
const mockReadFile = jest.fn().mockRejectedValue({ code: 'ENOENT' });

jest.mock('fs/promises', () => ({
  ...jest.requireActual('fs/promises'),
  readdir: jest.fn().mockResolvedValue([]),
  readFile: (...args: unknown[]) => mockReadFile(...args),
  writeFile: (...args: unknown[]) => mockWriteFile(...args),
  unlink: jest.fn().mockResolvedValue(undefined),
  mkdir: (...args: unknown[]) => mockMkdir(...args),
  access: (...args: unknown[]) => mockAccess(...args),
  copyFile: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../storage/node-fs-adapter', () => {
  const path = jest.requireActual('path');
  return {
    NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({
      exists: jest.fn().mockResolvedValue(false),
      mkdir: jest.fn().mockResolvedValue(undefined),
      readFile: jest.fn(),
      writeFile: jest.fn(),
      appendFile: jest.fn().mockResolvedValue(undefined),
      deleteFile: jest.fn(),
      listFiles: jest.fn().mockResolvedValue([]),
      joinPath: (...s: string[]) => path.join(...s),
      dirname: (p: string) => path.dirname(p),
      basename: (p: string) => path.basename(p),
    })),
  };
});

import { IPCHandlers } from '../../handlers';
import * as Y from 'yjs';

describe('DOCX Export Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;

  beforeEach(async () => {
    resetUuidCounter();
    mocks = createAllMocks();
    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));

    // Reset dialog mocks
    mockShowSaveDialog.mockReset();
    mockShowOpenDialog.mockReset();
    mockShowMessageBox.mockReset();
    mockWriteFile.mockReset().mockResolvedValue(undefined);
    mockMkdir.mockReset().mockResolvedValue(undefined);
    mockReadFile.mockReset().mockRejectedValue({ code: 'ENOENT' });
    mockAccess.mockReset().mockRejectedValue({ code: 'ENOENT' });
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  describe('export:noteToDocx', () => {
    function setupMockNote(noteId: string, title: string, sdId: string): void {
      // Mock database.getNote
      mocks.database.getNote.mockResolvedValue({
        id: noteId,
        title,
        sdId,
        folderId: 'folder-1',
        pinned: false,
        created: 1000,
        modified: 2000,
        deleted: false,
      });

      // Mock CRDT loading
      mocks.crdtManager.loadNote.mockResolvedValue(undefined);

      // Create a mock Y.Doc with content
      const doc = new Y.Doc();
      const content = doc.getXmlFragment('content');
      const p = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Test content');
      p.insert(0, [text]);
      content.insert(0, [p]);

      mocks.crdtManager.getDocument.mockReturnValue(doc);
    }

    it('should export a single note to DOCX when user selects a file path', async () => {
      const noteId = 'note-123';
      const sdId = 'sd-1';
      setupMockNote(noteId, 'Test Note', sdId);

      // User selects a save path
      mockShowSaveDialog.mockResolvedValue({
        canceled: false,
        filePath: '/export/Test Note.docx',
      });

      const mockEvent = { sender: { id: 1 } } as any;
      const result = await invokeHandler('export:noteToDocx', mockEvent, noteId, sdId);

      expect(result).toEqual({ success: true });
      expect(mockShowSaveDialog).toHaveBeenCalled();
      expect(mockWriteFile).toHaveBeenCalledWith('/export/Test Note.docx', expect.any(Buffer));
    });

    it('should return null when user cancels the save dialog', async () => {
      const noteId = 'note-123';
      const sdId = 'sd-1';
      setupMockNote(noteId, 'Test Note', sdId);

      mockShowSaveDialog.mockResolvedValue({ canceled: true });

      const mockEvent = { sender: { id: 1 } } as any;
      const result = await invokeHandler('export:noteToDocx', mockEvent, noteId, sdId);

      expect(result).toBeNull();
      expect(mockWriteFile).not.toHaveBeenCalled();
    });

    it('should handle note not found', async () => {
      mocks.database.getNote.mockResolvedValue(null);

      const mockEvent = { sender: { id: 1 } } as any;
      const result = await invokeHandler('export:noteToDocx', mockEvent, 'nonexistent', 'sd-1');

      expect(result).toEqual({
        success: false,
        error: expect.stringContaining('not found'),
      });
    });
  });

  describe('export:notesToDocx', () => {
    it('should export multiple notes to a directory', async () => {
      const noteIds = ['note-1', 'note-2'];

      // Mock database.getNotes
      mocks.database.getNotes.mockResolvedValue([
        {
          id: 'note-1',
          title: 'Note One',
          sdId: 'sd-1',
          folderId: 'folder-1',
          pinned: false,
          created: 1000,
          modified: 2000,
          deleted: false,
        },
        {
          id: 'note-2',
          title: 'Note Two',
          sdId: 'sd-1',
          folderId: 'folder-1',
          pinned: false,
          created: 1000,
          modified: 2000,
          deleted: false,
        },
      ]);

      mocks.crdtManager.loadNote.mockResolvedValue(undefined);

      // Create mock Y.Docs for each note
      for (const noteId of noteIds) {
        const doc = new Y.Doc();
        const content = doc.getXmlFragment('content');
        const p = new Y.XmlElement('paragraph');
        const text = new Y.XmlText();
        text.insert(0, `Content for ${noteId}`);
        p.insert(0, [text]);
        content.insert(0, [p]);
        mocks.crdtManager.getDocument.mockReturnValueOnce(doc);
      }

      // User selects an export directory
      mockShowOpenDialog.mockResolvedValue({
        canceled: false,
        filePaths: ['/export/dir'],
      });

      const mockEvent = { sender: { id: 1 } } as any;
      const result = await invokeHandler('export:notesToDocx', mockEvent, noteIds);

      expect(result).toEqual({
        success: true,
        exportedCount: 2,
        errors: [],
      });
      expect(mockWriteFile).toHaveBeenCalledTimes(2);
    });

    it('should return null when user cancels directory selection', async () => {
      mockShowOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });

      const mockEvent = { sender: { id: 1 } } as any;
      const result = await invokeHandler('export:notesToDocx', mockEvent, ['note-1']);

      expect(result).toBeNull();
      expect(mockWriteFile).not.toHaveBeenCalled();
    });
  });
});
