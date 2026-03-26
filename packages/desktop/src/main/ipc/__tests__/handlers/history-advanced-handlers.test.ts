/**
 * Advanced History Handler Tests
 *
 * Tests for:
 * - history:computeDiff — character-level diff between two points in history
 * - history:duplicateAtPoint — create a new note with CRDT state up to a given point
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
    appendFile: jest.fn().mockResolvedValue(undefined),
    deleteFile: jest.fn().mockResolvedValue(undefined),
    listFiles: jest.fn().mockResolvedValue([]),
    listDirectories: jest.fn().mockResolvedValue([]),
    joinPath: jest.fn((...parts: string[]) => parts.join('/')),
    basename: jest.fn((p: string) => p.split('/').pop() ?? p),
  })),
}));

jest.mock('../../../oembed', () => ({
  OEmbedService: jest.fn().mockImplementation(() => ({})),
}));

jest.mock('../../../database/oembed-repository', () => ({
  OEmbedRepository: jest.fn().mockImplementation(() => ({})),
}));

// Mock computeTextDiff
const mockComputeTextDiff = jest.fn();
const mockBuildTimeline = jest.fn().mockResolvedValue([]);
const mockAnnotateSessionsWithTags = jest.fn();
jest.mock('@notecove/shared/history', () => ({
  TimelineBuilder: jest.fn().mockImplementation(() => ({
    buildTimeline: mockBuildTimeline,
    annotateSessionsWithTags: mockAnnotateSessionsWithTags,
  })),
  computeTextDiff: mockComputeTextDiff,
}));

// Mock RevisionTagsDoc
jest.mock('@shared/crdt', () => ({
  RevisionTagsDoc: jest.fn().mockImplementation(() => ({
    getTags: jest.fn().mockReturnValue([]),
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

describe('Advanced History Handlers', () => {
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

  describe('history:computeDiff', () => {
    it('reconstructs two doc states and returns diff result', async () => {
      const pointA = { timestamp: 1000 };
      const pointB = { timestamp: 2000 };
      const diffResult = {
        textA: 'Hello world',
        textB: 'Hello beautiful world',
        hunks: [
          { type: 'equal', text: 'Hello ' },
          { type: 'insert', text: 'beautiful ' },
          { type: 'equal', text: 'world' },
        ],
      };
      mockComputeTextDiff.mockReturnValue(diffResult);

      const sessions = [
        {
          id: 's1',
          startTime: 500,
          endTime: 2500,
          updateCount: 2,
          instanceIds: ['inst-1'],
          updates: [
            { timestamp: 1000, data: new Uint8Array([10]) },
            { timestamp: 2000, data: new Uint8Array([20]) },
          ],
        },
      ];
      mockBuildTimeline.mockResolvedValue(sessions);

      const result = await invokeHandler('history:computeDiff', mockEvent, noteId, pointA, pointB);

      expect(mockComputeTextDiff).toHaveBeenCalled();
      expect(result).toEqual(diffResult);
    });

    it('throws when note is not found', async () => {
      mocks.database.getNote.mockResolvedValue(null);
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      });

      await expect(
        invokeHandler(
          'history:computeDiff',
          mockEvent,
          'nonexistent',
          { timestamp: 0 },
          { timestamp: 1 }
        )
      ).rejects.toThrow('Note or task not found: nonexistent');
    });
  });

  describe('history:duplicateAtPoint', () => {
    it('creates a new note with title + suffix and returns its id', async () => {
      const point = { timestamp: 1500 };
      const sessions = [
        {
          id: 's1',
          startTime: 1000,
          endTime: 2000,
          updateCount: 1,
          instanceIds: ['inst-1'],
          updates: [{ timestamp: 1500, data: new Uint8Array([10]) }],
        },
      ];
      mockBuildTimeline.mockResolvedValue(sessions);

      const result = await invokeHandler(
        'history:duplicateAtPoint',
        mockEvent,
        noteId,
        point,
        ' (v1)'
      );

      // Should upsert a note in the database with the suffix prepended to the title
      expect(mocks.database.upsertNote).toHaveBeenCalled();
      const upsertArgs = mocks.database.upsertNote.mock.calls[0] as unknown[];
      expect(upsertArgs[0]).toMatchObject({ sdId, title: expect.stringContaining('Test Note') });
      expect((upsertArgs[0] as { title: string }).title).toContain('(v1)');
      // Prefix should come before the original title
      expect((upsertArgs[0] as { title: string }).title).toMatch(/^\(v1\)/);

      expect(typeof result).toBe('string');
      expect((result as string).length).toBeGreaterThan(0);
    });

    it('throws when source note is not found', async () => {
      mocks.database.getNote.mockResolvedValue(null);

      await expect(
        invokeHandler(
          'history:duplicateAtPoint',
          mockEvent,
          'nonexistent',
          { timestamp: 1000 },
          ' (copy)'
        )
      ).rejects.toThrow('Duplicate from history is only supported for notes, not tasks.');
    });

    it('loads the source note CRDT doc', async () => {
      mockBuildTimeline.mockResolvedValue([]);

      await invokeHandler(
        'history:duplicateAtPoint',
        mockEvent,
        noteId,
        { timestamp: 0 },
        ' (snapshot)'
      );

      // Should have loaded the source CRDT doc
      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(noteId, sdId);
    });

    it('only applies updates up to the point timestamp', async () => {
      const Y = require('yjs'); // eslint-disable-line @typescript-eslint/no-require-imports
      const sessions = [
        {
          id: 's1',
          startTime: 1000,
          endTime: 3000,
          updateCount: 3,
          instanceIds: ['inst-1'],
          updates: [
            { timestamp: 1000, data: new Uint8Array([10]) },
            { timestamp: 2000, data: new Uint8Array([20]) },
            { timestamp: 3000, data: new Uint8Array([30]) }, // after cutoff
          ],
        },
      ];
      mockBuildTimeline.mockResolvedValue(sessions);

      await invokeHandler(
        'history:duplicateAtPoint',
        mockEvent,
        noteId,
        { timestamp: 2000 },
        ' (mid)'
      );

      // Should apply updates at 1000 and 2000 to the reconstruction doc (not 3000),
      // plus one more call to apply the reconstructed state to the new note doc
      const calls = (Y.applyUpdate as jest.Mock).mock.calls;
      const dataArgs = calls.map((c: unknown[]) => c[1]);
      expect(dataArgs).toContainEqual(new Uint8Array([10]));
      expect(dataArgs).toContainEqual(new Uint8Array([20]));
      expect(dataArgs).not.toContainEqual(new Uint8Array([30]));
    });
  });
});
