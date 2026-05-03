/**
 * History Handlers Tests
 *
 * Tests for note history IPC handlers: timeline, stats, reconstruction, preview.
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

// Mock TimelineBuilder
const mockBuildTimeline = jest.fn();
const mockAnnotateSessionsWithTags = jest.fn();
jest.mock('@notecove/shared/history', () => ({
  TimelineBuilder: jest.fn().mockImplementation(() => ({
    buildTimeline: mockBuildTimeline,
    annotateSessionsWithTags: mockAnnotateSessionsWithTags,
  })),
  computeTextDiff: jest.fn(),
}));

// Mock RevisionTagsDoc
const mockGetTagsForTimeline = jest.fn().mockReturnValue([]);
jest.mock('@shared/crdt', () => ({
  RevisionTagsDoc: jest.fn().mockImplementation(() => ({
    getTags: mockGetTagsForTimeline,
  })),
}));

// Mock Yjs
const mockMap = {
  set: jest.fn(),
  get: jest.fn(),
  forEach: jest.fn(),
};
const mockYDoc = {
  getXmlFragment: jest
    .fn()
    .mockReturnValue({ forEach: jest.fn(), toJSON: jest.fn().mockReturnValue({}) }),
  getMap: jest.fn().mockReturnValue(mockMap),
};

jest.mock('yjs', () => ({
  Doc: jest.fn().mockImplementation(() => mockYDoc),
  Map: jest.fn().mockImplementation(() => ({
    set: jest.fn(),
    get: jest.fn(),
  })),
  applyUpdate: jest.fn(),
  encodeStateAsUpdate: jest.fn().mockReturnValue(new Uint8Array([1, 2, 3])),
  encodeStateVector: jest.fn().mockReturnValue(new Uint8Array([4, 5, 6])),
  XmlText: class MockXmlText {},
  XmlElement: class MockXmlElement {},
}));

import { IPCHandlers } from '../../handlers';

describe('History Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  const mockEvent = createMockEvent();

  beforeEach(async () => {
    resetUuidCounter();
    jest.clearAllMocks();

    mocks = createAllMocks();
    mocks.database.getNote.mockResolvedValue({ id: 'note-1', sdId: 'sd-1', title: 'Test' });
    mocks.appendLogManager.getSDPath.mockReturnValue('/mock/sd/path');

    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  describe('history:getTimeline', () => {
    it('returns timeline sessions for a note', async () => {
      const sessions = [
        {
          id: 'session-1',
          startTime: 1000,
          endTime: 2000,
          updateCount: 5,
          instanceIds: ['inst-1'],
          updates: [],
        },
        {
          id: 'session-2',
          startTime: 3000,
          endTime: 4000,
          updateCount: 3,
          instanceIds: ['inst-2'],
          updates: [],
        },
      ];
      mockBuildTimeline.mockResolvedValue(sessions);

      const result = await invokeHandler('history:getTimeline', mockEvent, 'note-1');

      expect(mocks.database.getNote).toHaveBeenCalledWith('note-1');
      expect(mocks.appendLogManager.getSDPath).toHaveBeenCalledWith('sd-1');
      expect(result).toEqual(sessions);
    });

    it('annotates sessions with tags from the note CRDT doc', async () => {
      const sessions = [
        {
          id: 'session-1',
          startTime: 1000,
          endTime: 2000,
          updateCount: 1,
          instanceIds: ['inst-1'],
          updates: [],
        },
      ];
      mockBuildTimeline.mockResolvedValue(sessions);
      const tags = [{ id: 'tag-1', name: 'v1', stateVector: new Uint8Array([1]), createdAt: 1500 }];
      mockGetTagsForTimeline.mockReturnValue(tags);

      await invokeHandler('history:getTimeline', mockEvent, 'note-1');

      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith('note-1', 'sd-1', false);
      expect(mockAnnotateSessionsWithTags).toHaveBeenCalledWith(sessions, tags);
    });

    it('throws when note is not found', async () => {
      mocks.database.getNote.mockResolvedValue(null);
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      });

      await expect(invokeHandler('history:getTimeline', mockEvent, 'nonexistent')).rejects.toThrow(
        'Note or task not found: nonexistent'
      );
    });
  });

  describe('history:getStats', () => {
    it('computes aggregated statistics from sessions', async () => {
      const sessions = [
        {
          id: 'session-1',
          startTime: 1000,
          endTime: 2000,
          updateCount: 5,
          instanceIds: ['inst-1', 'inst-2'],
          updates: [],
        },
        {
          id: 'session-2',
          startTime: 3000,
          endTime: 4000,
          updateCount: 3,
          instanceIds: ['inst-2', 'inst-3'],
          updates: [],
        },
      ];
      mockBuildTimeline.mockResolvedValue(sessions);

      const result = await invokeHandler<any>('history:getStats', mockEvent, 'note-1');

      expect(result.totalUpdates).toBe(8); // 5 + 3
      expect(result.totalSessions).toBe(2);
      expect(result.firstEdit).toBe(1000);
      expect(result.lastEdit).toBe(4000);
      expect(result.instanceCount).toBe(3); // inst-1, inst-2, inst-3
      expect(result.instances).toHaveLength(3);
    });

    it('returns null timestamps when no sessions exist', async () => {
      mockBuildTimeline.mockResolvedValue([]);

      const result = await invokeHandler<any>('history:getStats', mockEvent, 'note-1');

      expect(result.totalUpdates).toBe(0);
      expect(result.totalSessions).toBe(0);
      expect(result.firstEdit).toBeNull();
      expect(result.lastEdit).toBeNull();
      expect(result.instanceCount).toBe(0);
    });
  });

  describe('history:reconstructAt', () => {
    it('applies updates up to target timestamp and returns encoded state', async () => {
      const Y = require('yjs'); // eslint-disable-line @typescript-eslint/no-require-imports
      const sessions = [
        {
          id: 'session-1',
          startTime: 1000,
          endTime: 2000,
          updateCount: 2,
          instanceIds: ['inst-1'],
          updates: [
            { timestamp: 1000, data: new Uint8Array([10]) },
            { timestamp: 1500, data: new Uint8Array([20]) },
          ],
        },
        {
          id: 'session-2',
          startTime: 3000,
          endTime: 4000,
          updateCount: 1,
          instanceIds: ['inst-1'],
          updates: [{ timestamp: 3000, data: new Uint8Array([30]) }],
        },
      ];
      mockBuildTimeline.mockResolvedValue(sessions);

      const point = { timestamp: 2000 };
      const result = await invokeHandler('history:reconstructAt', mockEvent, 'note-1', point);

      // Should apply updates at timestamps 1000 and 1500 (both <= 2000)
      // but NOT the update at 3000
      expect(Y.applyUpdate).toHaveBeenCalledTimes(2);
      expect(Y.applyUpdate).toHaveBeenCalledWith(expect.anything(), new Uint8Array([10]));
      expect(Y.applyUpdate).toHaveBeenCalledWith(expect.anything(), new Uint8Array([20]));
      expect(Y.encodeStateAsUpdate).toHaveBeenCalled();
      expect(result).toEqual(new Uint8Array([1, 2, 3]));
    });

    it('writes a restore history entry to the reconstructed doc', async () => {
      mockBuildTimeline.mockResolvedValue([]);

      await invokeHandler('history:reconstructAt', mockEvent, 'note-1', { timestamp: 1000 });

      // getMap('restoreHistory') should have been called on the reconstructed doc
      expect(mockYDoc.getMap).toHaveBeenCalledWith('restoreHistory');
      // A new restore entry should have been set on the map
      expect(mockMap.set).toHaveBeenCalled();
    });
  });

  describe('history:getSessionPreview', () => {
    it('throws when session is not found', async () => {
      mockBuildTimeline.mockResolvedValue([
        { id: 'session-1', updates: [], instanceIds: [], startTime: 0, endTime: 0, updateCount: 0 },
      ]);

      await expect(
        invokeHandler('history:getSessionPreview', mockEvent, 'note-1', 'nonexistent-session')
      ).rejects.toThrow('Session not found: nonexistent-session');
    });

    it('returns preview text for a session', async () => {
      const sessions = [
        {
          id: 'session-1',
          startTime: 1000,
          endTime: 2000,
          updateCount: 1,
          instanceIds: ['inst-1'],
          updates: [{ timestamp: 1000, data: new Uint8Array([10]) }],
        },
      ];
      mockBuildTimeline.mockResolvedValue(sessions);

      // The extractPreview function uses doc.getXmlFragment('content').forEach()
      // which is mocked to do nothing, so previews will be empty strings
      const result = await invokeHandler<any>(
        'history:getSessionPreview',
        mockEvent,
        'note-1',
        'session-1'
      );

      expect(result).toHaveProperty('firstPreview');
      expect(result).toHaveProperty('lastPreview');
      expect(typeof result.firstPreview).toBe('string');
      expect(typeof result.lastPreview).toBe('string');
    });
  });

  describe('task history support', () => {
    const taskId = 'task-abc';
    const taskSdId = 'sd-task';

    beforeEach(() => {
      // Note lookup returns null — this is a task, not a note
      mocks.database.getNote.mockResolvedValue(null);
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue({ id: taskId, sdId: taskSdId, title: 'My Task' }),
      });
      mockBuildTimeline.mockResolvedValue([]);
    });

    it('history:getTimeline resolves for a task ID', async () => {
      await expect(invokeHandler('history:getTimeline', mockEvent, taskId)).resolves.not.toThrow();
      expect(mocks.appendLogManager.getSDPath).toHaveBeenCalledWith(taskSdId);
    });

    it('history:getStats resolves for a task ID', async () => {
      const result = await invokeHandler<any>('history:getStats', mockEvent, taskId);
      expect(result.totalSessions).toBe(0);
      expect(mocks.appendLogManager.getSDPath).toHaveBeenCalledWith(taskSdId);
    });

    it('history:getTimeline throws when neither note nor task is found', async () => {
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      });
      await expect(invokeHandler('history:getTimeline', mockEvent, 'nonexistent')).rejects.toThrow(
        'Note or task not found: nonexistent'
      );
    });
  });

  describe('peer_pending_updates integration', () => {
    const peerRow = {
      id: 'ppu-1',
      item_id: 'note-1',
      item_type: 'note',
      sender_instance_id: 'peer-inst-1',
      sender_sequence: 5,
      update_data: Buffer.from(new Uint8Array([99, 100])),
      received_at: 5000,
    };

    beforeEach(() => {
      mocks.database.getNote.mockResolvedValue({ id: 'note-1', sdId: 'sd-1', title: 'Test' });
      mockBuildTimeline.mockResolvedValue([]);
      // Return peer_pending_updates rows when querying that table
      mocks.database.adapter.all.mockImplementation((sql: string) => {
        if (String(sql).includes('peer_pending_updates')) {
          return Promise.resolve([peerRow]);
        }
        return Promise.resolve([]);
      });
    });

    it('history:getTimeline appends peer updates as a synthetic session', async () => {
      const result = await invokeHandler<any[]>('history:getTimeline', mockEvent, 'note-1');

      // Should have exactly one session — the synthetic peer session
      expect(result).toHaveLength(1);
      const session = result[0];
      expect(session.startTime).toBe(5000);
      expect(session.endTime).toBe(5000);
      expect(session.instanceIds).toContain('peer-inst-1');
      expect(session.updates).toHaveLength(1);
      expect(session.updates[0].instanceId).toBe('peer-inst-1');
      expect(session.updates[0].timestamp).toBe(5000);
      expect(session.updates[0].data).toEqual(new Uint8Array([99, 100]));
    });

    it('history:getTimeline omits peer session when no peer updates exist', async () => {
      mocks.database.adapter.all.mockResolvedValue([]);
      mockBuildTimeline.mockResolvedValue([]);

      const result = await invokeHandler<any[]>('history:getTimeline', mockEvent, 'note-1');

      expect(result).toHaveLength(0);
    });

    it('history:reconstructAt applies peer updates within timestamp range', async () => {
      const Y = require('yjs'); // eslint-disable-line @typescript-eslint/no-require-imports
      // Disk sessions have one update at t=1000
      mockBuildTimeline.mockResolvedValue([
        {
          id: 'session-1',
          startTime: 1000,
          endTime: 1000,
          updateCount: 1,
          instanceIds: ['local-inst'],
          updates: [{ timestamp: 1000, data: new Uint8Array([10]) }],
        },
      ]);

      const point = { timestamp: 6000 };
      await invokeHandler('history:reconstructAt', mockEvent, 'note-1', point);

      // Should have applied the disk update AND the peer update (both <= 6000)
      expect(Y.applyUpdate).toHaveBeenCalledWith(expect.anything(), new Uint8Array([10]));
      expect(Y.applyUpdate).toHaveBeenCalledWith(expect.anything(), new Uint8Array([99, 100]));
    });

    it('history:reconstructAt excludes peer updates beyond timestamp', async () => {
      const Y = require('yjs'); // eslint-disable-line @typescript-eslint/no-require-imports
      mockBuildTimeline.mockResolvedValue([]);

      // Point is before the peer update (receivedAt=5000)
      const point = { timestamp: 4000 };
      await invokeHandler('history:reconstructAt', mockEvent, 'note-1', point);

      // Peer update at t=5000 should NOT be applied
      expect(Y.applyUpdate).not.toHaveBeenCalledWith(expect.anything(), new Uint8Array([99, 100]));
    });

    it('history:getFullStateAt applies peer updates within timestamp range', async () => {
      const Y = require('yjs'); // eslint-disable-line @typescript-eslint/no-require-imports
      mockBuildTimeline.mockResolvedValue([]);

      const point = { timestamp: 6000 };
      await invokeHandler('history:getFullStateAt', mockEvent, 'note-1', point);

      expect(Y.applyUpdate).toHaveBeenCalledWith(expect.anything(), new Uint8Array([99, 100]));
    });

    it('history:getFullStateAt excludes peer updates beyond timestamp', async () => {
      const Y = require('yjs'); // eslint-disable-line @typescript-eslint/no-require-imports
      mockBuildTimeline.mockResolvedValue([]);

      const point = { timestamp: 3000 };
      await invokeHandler('history:getFullStateAt', mockEvent, 'note-1', point);

      expect(Y.applyUpdate).not.toHaveBeenCalledWith(expect.anything(), new Uint8Array([99, 100]));
    });
  });
});
