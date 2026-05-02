/**
 * History Handlers — peer_pending_updates integration tests
 *
 * TDD Red phase: verifies that history handlers fetch pending peer updates from the
 * DB and pass them as HistoryUpdate[] to buildTimeline(). Tests must FAIL until
 * history-handlers.ts is updated (Step 5).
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
  BrowserWindow: { getAllWindows: jest.fn(() => []) },
  app: { getPath: jest.fn((name: string) => `/mock/${name}`) },
}));
jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn(() => require('./test-utils').nextUuid()),
}));
jest.mock('uuid', () => ({
  v4: jest.fn(() => require('./test-utils').nextUuid()),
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
    joinPath: jest.fn((...parts: string[]) => parts.join('/')),
    basename: jest.fn((p: string) => p.split('/').pop() ?? p),
  })),
}));

jest.mock('../../../oembed', () => ({ OEmbedService: jest.fn().mockImplementation(() => ({})) }));
jest.mock('../../../database/oembed-repository', () => ({
  OEmbedRepository: jest.fn().mockImplementation(() => ({})),
}));

const mockBuildTimeline = jest.fn().mockResolvedValue([]);
const mockAnnotateSessionsWithTags = jest.fn();
const mockGetHistoryStats = jest.fn();
jest.mock('@notecove/shared/history', () => ({
  TimelineBuilder: jest.fn().mockImplementation(() => ({
    buildTimeline: mockBuildTimeline,
    annotateSessionsWithTags: mockAnnotateSessionsWithTags,
    getHistoryStats: mockGetHistoryStats,
  })),
  computeTextDiff: jest.fn(),
}));

jest.mock('@shared/crdt', () => ({
  RevisionTagsDoc: jest.fn().mockImplementation(() => ({ getTags: jest.fn().mockReturnValue([]) })),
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

const PENDING_ROW = {
  id: 'row-1',
  itemId: 'note-1',
  itemType: 'note' as const,
  senderInstanceId: 'peer-device-A',
  senderSequence: 3,
  updateData: new Uint8Array([10, 20, 30]),
  receivedAt: 5000,
};

describe('History Handlers — peer_pending_updates integration', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  const mockEvent = createMockEvent();

  beforeEach(async () => {
    resetUuidCounter();
    jest.clearAllMocks();
    mockBuildTimeline.mockResolvedValue([]);

    mocks = createAllMocks();
    mocks.database.getNote.mockResolvedValue({ id: 'note-1', sdId: 'sd-1', title: 'Test' });
    mocks.database.getTaskRepository.mockReturnValue({
      getTask: jest.fn().mockResolvedValue(null),
    });
    mocks.appendLogManager.getSDPath.mockReturnValue('/mock/sd/path');

    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  describe('getPendingHistoryUpdates helper (via history:getTimeline)', () => {
    it('passes pending updates converted from DB rows to buildTimeline()', async () => {
      mocks.database.getPeerPendingUpdatesRepository.mockReturnValue({
        getByItem: jest.fn().mockResolvedValue([PENDING_ROW]),
        insert: jest.fn(),
        deleteUpToSequence: jest.fn(),
      });

      await invokeHandler('history:getTimeline', mockEvent, 'note-1');

      expect(mockBuildTimeline).toHaveBeenCalledWith(
        expect.stringContaining('/'),
        expect.arrayContaining([
          expect.objectContaining({
            instanceId: 'peer-device-A',
            timestamp: 5000,
            sequence: 3,
            data: PENDING_ROW.updateData,
          }),
        ])
      );
    });

    it('passes an empty array when no pending updates exist', async () => {
      // default mock already returns [] from getByItem

      await invokeHandler('history:getTimeline', mockEvent, 'note-1');

      // buildTimeline should still be called (with empty pending array or no second arg that
      // contains any pending updates)
      expect(mockBuildTimeline).toHaveBeenCalled();
      const callArgs = mockBuildTimeline.mock.calls[0] as unknown[];
      const pendingArg = callArgs[1] as unknown[] | undefined;
      expect(
        pendingArg === undefined || (Array.isArray(pendingArg) && pendingArg.length === 0)
      ).toBe(true);
    });

    it('uses receivedAt as the timestamp for pending updates', async () => {
      const rowWithCustomTimestamp = { ...PENDING_ROW, receivedAt: 99999 };
      mocks.database.getPeerPendingUpdatesRepository.mockReturnValue({
        getByItem: jest.fn().mockResolvedValue([rowWithCustomTimestamp]),
        insert: jest.fn(),
        deleteUpToSequence: jest.fn(),
      });

      await invokeHandler('history:getTimeline', mockEvent, 'note-1');

      const pendingArg = mockBuildTimeline.mock.calls[0]?.[1] as unknown[] | undefined;
      expect(pendingArg).toBeDefined();
      expect((pendingArg as Array<{ timestamp: number }>)[0]?.timestamp).toBe(99999);
    });
  });

  describe('history:reconstructAt with pending updates', () => {
    it('passes pending updates to buildTimeline() during reconstruction', async () => {
      mocks.database.getPeerPendingUpdatesRepository.mockReturnValue({
        getByItem: jest.fn().mockResolvedValue([PENDING_ROW]),
        insert: jest.fn(),
        deleteUpToSequence: jest.fn(),
      });

      await invokeHandler('history:reconstructAt', mockEvent, 'note-1', { timestamp: 6000 });

      expect(mockBuildTimeline).toHaveBeenCalledWith(
        expect.stringContaining('/'),
        expect.arrayContaining([expect.objectContaining({ instanceId: 'peer-device-A' })])
      );
    });
  });
});
