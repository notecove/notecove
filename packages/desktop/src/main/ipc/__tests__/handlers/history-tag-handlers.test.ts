/**
 * History Tag Handler Tests
 *
 * Tests for revision tag IPC handlers:
 * history:createTag, history:updateTag, history:deleteTag, history:getTags
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  invokeHandler,
  createMockEvent,
  type AllMocks,
} from './test-utils';

/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('electron', () => ({
  ipcMain: require('./test-utils').createMockIpcMain(),
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
  },
  app: {
    getPath: jest.fn((name: string) => `/mock/${name}`),
  },
}));

jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn(() => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));

jest.mock('uuid', () => ({
  v4: jest.fn(() => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));
/* eslint-enable @typescript-eslint/no-require-imports */

jest.mock('fs/promises', () => ({
  readdir: jest.fn().mockResolvedValue([]),
  readFile: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  writeFile: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
  mkdir: jest.fn().mockResolvedValue(undefined),
  access: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
}));

jest.mock('../../../storage/node-fs-adapter', () => ({
  NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({
    exists: jest.fn().mockResolvedValue(false),
    mkdir: jest.fn().mockResolvedValue(undefined),
    readFile: jest.fn().mockRejectedValue(new Error('ENOENT')),
    writeFile: jest.fn().mockResolvedValue(undefined),
    deleteFile: jest.fn().mockResolvedValue(undefined),
    listFiles: jest.fn().mockResolvedValue([]),
    listDirectories: jest.fn().mockResolvedValue([]),
  })),
}));

jest.mock('../../../oembed', () => ({
  OEmbedService: jest.fn().mockImplementation(() => ({})),
}));

jest.mock('../../../database/oembed-repository', () => ({
  OEmbedRepository: jest.fn().mockImplementation(() => ({})),
}));

jest.mock('@notecove/shared/history', () => ({
  TimelineBuilder: jest.fn().mockImplementation(() => ({
    buildTimeline: jest.fn().mockResolvedValue([]),
    annotateSessionsWithTags: jest.fn(),
  })),
  computeTextDiff: jest.fn(),
}));

// Mock RevisionTagsDoc so we can control its behaviour in tests
const mockCreateTag = jest.fn();
const mockGetTags = jest.fn();
const mockUpdateTagName = jest.fn();
const mockDeleteTag = jest.fn();

jest.mock('@shared/crdt', () => ({
  RevisionTagsDoc: jest.fn().mockImplementation(() => ({
    createTag: mockCreateTag,
    getTags: mockGetTags,
    updateTagName: mockUpdateTagName,
    deleteTag: mockDeleteTag,
  })),
}));

jest.mock('yjs', () => ({
  Doc: jest.fn().mockImplementation(() => ({
    getXmlFragment: jest.fn().mockReturnValue({ forEach: jest.fn() }),
    getMap: jest.fn().mockReturnValue({ set: jest.fn(), get: jest.fn(), forEach: jest.fn() }),
  })),
  Map: jest.fn().mockImplementation(() => ({ set: jest.fn(), get: jest.fn() })),
  applyUpdate: jest.fn(),
  encodeStateAsUpdate: jest.fn().mockReturnValue(new Uint8Array([1, 2, 3])),
  encodeStateVector: jest.fn().mockReturnValue(new Uint8Array([4, 5, 6])),
  XmlText: class MockXmlText {},
  XmlElement: class MockXmlElement {},
}));

import { IPCHandlers } from '../../handlers';

describe('History Tag Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  const mockEvent = createMockEvent();
  const noteId = 'note-1';
  const sdId = 'sd-1';

  beforeEach(async () => {
    resetUuidCounter();
    jest.clearAllMocks();

    mocks = createAllMocks();
    mocks.database.getNote.mockResolvedValue({ id: noteId, sdId, title: 'Test Note' });
    mocks.appendLogManager.getSDPath.mockReturnValue('/mock/sd/path');

    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  describe('history:createTag', () => {
    it('creates a tag and returns its id', async () => {
      const stateVector = new Uint8Array([1, 2, 3]);
      mockCreateTag.mockReturnValue('new-tag-id');

      const result = await invokeHandler(
        'history:createTag',
        mockEvent,
        noteId,
        'Release candidate',
        stateVector
      );

      expect(mockCreateTag).toHaveBeenCalledWith('Release candidate', stateVector, undefined);
      expect(result).toBe('new-tag-id');
    });

    it('throws when note is not found', async () => {
      mocks.database.getNote.mockResolvedValue(null);
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      });

      await expect(
        invokeHandler('history:createTag', mockEvent, 'nonexistent', 'tag', new Uint8Array())
      ).rejects.toThrow('Note or task not found: nonexistent');
    });

    it('loads the note CRDT doc to access revisionTags map', async () => {
      mockCreateTag.mockReturnValue('tag-id');

      await invokeHandler('history:createTag', mockEvent, noteId, 'v1', new Uint8Array([1]));

      // The crdtManager must have been used to load and get the note doc
      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(noteId, sdId, false);
      expect(mocks.crdtManager.getNoteDoc).toHaveBeenCalledWith(noteId);
    });
  });

  describe('history:getTags', () => {
    it('returns all tags for a note', async () => {
      const tags = [
        { id: 'tag-1', name: 'v1', stateVector: new Uint8Array([1]), createdAt: 1000 },
        { id: 'tag-2', name: 'v2', stateVector: new Uint8Array([2]), createdAt: 2000 },
      ];
      mockGetTags.mockReturnValue(tags);

      const result = await invokeHandler('history:getTags', mockEvent, noteId);

      expect(result).toEqual(tags);
    });

    it('returns empty array when no tags exist', async () => {
      mockGetTags.mockReturnValue([]);

      const result = await invokeHandler('history:getTags', mockEvent, noteId);

      expect(result).toEqual([]);
    });

    it('throws when note is not found', async () => {
      mocks.database.getNote.mockResolvedValue(null);
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      });

      await expect(invokeHandler('history:getTags', mockEvent, 'nonexistent')).rejects.toThrow(
        'Note or task not found: nonexistent'
      );
    });
  });

  describe('history:updateTag', () => {
    it('updates the tag name', async () => {
      await invokeHandler('history:updateTag', mockEvent, noteId, 'tag-123', 'New Name');

      expect(mockUpdateTagName).toHaveBeenCalledWith('tag-123', 'New Name');
    });

    it('throws when note is not found', async () => {
      mocks.database.getNote.mockResolvedValue(null);
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      });

      await expect(
        invokeHandler('history:updateTag', mockEvent, 'nonexistent', 'tag-123', 'name')
      ).rejects.toThrow('Note or task not found: nonexistent');
    });

    it('propagates error when tag does not exist', async () => {
      mockUpdateTagName.mockImplementation(() => {
        throw new Error('Revision tag not found: bad-tag-id');
      });

      await expect(
        invokeHandler('history:updateTag', mockEvent, noteId, 'bad-tag-id', 'name')
      ).rejects.toThrow('Revision tag not found: bad-tag-id');
    });
  });

  describe('history:deleteTag', () => {
    it('deletes the tag', async () => {
      await invokeHandler('history:deleteTag', mockEvent, noteId, 'tag-123');

      expect(mockDeleteTag).toHaveBeenCalledWith('tag-123');
    });

    it('throws when note is not found', async () => {
      mocks.database.getNote.mockResolvedValue(null);
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      });

      await expect(
        invokeHandler('history:deleteTag', mockEvent, 'nonexistent', 'tag-123')
      ).rejects.toThrow('Note or task not found: nonexistent');
    });

    it('propagates error when tag does not exist', async () => {
      mockDeleteTag.mockImplementation(() => {
        throw new Error('Revision tag not found: bad-tag-id');
      });

      await expect(
        invokeHandler('history:deleteTag', mockEvent, noteId, 'bad-tag-id')
      ).rejects.toThrow('Revision tag not found: bad-tag-id');
    });
  });
});
