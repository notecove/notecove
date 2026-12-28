/**
 * Tests for CRDTManagerImpl's chat channel lifecycle: loadChannel / unloadChannel /
 * getChannelDoc.
 *
 * Mirrors the loadNote / unloadNote / getNoteDoc describe blocks in
 * crdt-manager.test.ts: cache-hit ref counting, concurrent-load dedup, and
 * refCount-gated unload.
 */

import * as Y from 'yjs';
import { ChannelDoc } from '@shared/crdt';
import { CRDTManagerImpl } from '../crdt-manager';
import type { AppendLogManager, NoteVectorClock } from '@shared/storage';
import type { SqliteDatabase } from '../../database/database';

jest.mock('@shared/storage', () => {
  const actual = jest.requireActual('@shared/storage');
  return {
    ...actual,
    DocumentSnapshot: {
      ...actual.DocumentSnapshot,
      createEmpty: jest.fn(() => {
        const doc = new (jest.requireActual('yjs').Doc)() as Y.Doc;
        return {
          getDoc: jest.fn(() => doc),
          destroy: jest.fn(),
        };
      }),
      fromStorage: jest.fn((state: Uint8Array, initialVectorClock: NoteVectorClock) => {
        const doc = new (jest.requireActual('yjs').Doc)() as Y.Doc;
        Y.applyUpdate(doc, state);
        let vectorClock = { ...initialVectorClock };
        return {
          getDoc: jest.fn(() => doc),
          destroy: jest.fn(),
          getVectorClock: jest.fn(() => ({ ...vectorClock })),
          updateVectorClock: jest.fn((vc: NoteVectorClock) => {
            vectorClock = { ...vc };
          }),
        };
      }),
    },
  };
});

function createMockStorageManager(): jest.Mocked<AppendLogManager> & {
  loadChannel: jest.Mock;
  writeChannelUpdate: jest.Mock;
  saveChannelSnapshot: jest.Mock;
} {
  return {
    getInstanceId: jest.fn().mockReturnValue('test-instance'),
    getSDPath: jest.fn((sdId: string) => `/mock/storage/${sdId}`),
    loadChannel: jest.fn().mockImplementation(async () => ({
      doc: new Y.Doc(),
      vectorClock: {},
    })),
    writeChannelUpdate: jest.fn().mockResolvedValue({
      sequence: 1,
      offset: 0,
      file: 'test.crdtlog',
    }),
    saveChannelSnapshot: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<AppendLogManager> & {
    loadChannel: jest.Mock;
    writeChannelUpdate: jest.Mock;
    saveChannelSnapshot: jest.Mock;
  };
}

function createMockDatabase(): jest.Mocked<SqliteDatabase> {
  return {
    getNote: jest.fn().mockResolvedValue({ sdId: 'default' }),
    getNotes: jest.fn().mockResolvedValue([]),
    getTaskRepository: jest.fn().mockReturnValue({
      getTask: jest.fn().mockResolvedValue(null),
    }),
  } as unknown as jest.Mocked<SqliteDatabase>;
}

describe('CRDTManagerImpl - chat channels', () => {
  let manager: CRDTManagerImpl;
  let mockStorageManager: ReturnType<typeof createMockStorageManager>;
  let mockDatabase: jest.Mocked<SqliteDatabase>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockStorageManager = createMockStorageManager();
    mockDatabase = createMockDatabase();
    manager = new CRDTManagerImpl(mockStorageManager, mockDatabase);
  });

  afterEach(() => {
    manager.destroy();
  });

  describe('getChannelDoc', () => {
    it('should return undefined for non-loaded channels', () => {
      expect(manager.getChannelDoc('non-existent-channel')).toBeUndefined();
    });

    it('should return a ChannelDoc wrapper once loaded', async () => {
      await manager.loadChannel('channel-1', 'test-sd');
      const channelDoc = manager.getChannelDoc('channel-1');
      expect(channelDoc).toBeInstanceOf(ChannelDoc);
    });
  });

  describe('loadChannel', () => {
    it('should load a channel from storage and return its Y.Doc', async () => {
      const doc = await manager.loadChannel('channel-1', 'test-sd');
      expect(doc).toBeInstanceOf(Y.Doc);
      expect(mockStorageManager.loadChannel).toHaveBeenCalledWith('test-sd', 'channel-1');
    });

    it('should increment refCount on cache hit instead of reloading from storage', async () => {
      await manager.loadChannel('channel-1', 'test-sd');
      await manager.loadChannel('channel-1', 'test-sd');

      expect(mockStorageManager.loadChannel).toHaveBeenCalledTimes(1);
      expect(manager.getChannelDoc('channel-1')).toBeDefined();
    });

    it('should deduplicate concurrent loads of the same channel', async () => {
      let loadCallCount = 0;
      mockStorageManager.loadChannel.mockImplementation(async () => {
        loadCallCount++;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return { doc: new Y.Doc(), vectorClock: {} };
      });

      const docs = await Promise.all([
        manager.loadChannel('concurrent-channel', 'test-sd'),
        manager.loadChannel('concurrent-channel', 'test-sd'),
        manager.loadChannel('concurrent-channel', 'test-sd'),
      ]);

      expect(docs[0]).toBe(docs[1]);
      expect(docs[1]).toBe(docs[2]);
      expect(loadCallCount).toBe(1);
      expect(mockStorageManager.loadChannel).toHaveBeenCalledTimes(1);
    });

    it('should load different channels independently', async () => {
      const [docA, docB] = await Promise.all([
        manager.loadChannel('channel-a', 'test-sd'),
        manager.loadChannel('channel-b', 'test-sd'),
      ]);

      expect(docA).not.toBe(docB);
      expect(mockStorageManager.loadChannel).toHaveBeenCalledTimes(2);
      expect(manager.getChannelDoc('channel-a')).toBeDefined();
      expect(manager.getChannelDoc('channel-b')).toBeDefined();
    });
  });

  describe('unloadChannel', () => {
    it('should not throw for non-existent channels', async () => {
      await expect(manager.unloadChannel('non-existent')).resolves.toBeUndefined();
    });

    it('should only decrement refCount when refCount > 1', async () => {
      await manager.loadChannel('channel-1', 'test-sd');
      await manager.loadChannel('channel-1', 'test-sd');

      expect(manager.getChannelDoc('channel-1')).toBeDefined();

      await manager.unloadChannel('channel-1');
      expect(manager.getChannelDoc('channel-1')).toBeDefined();

      await manager.unloadChannel('channel-1');
      expect(manager.getChannelDoc('channel-1')).toBeUndefined();
    });
  });

  describe('snapshot edit-count tracking across unload/reload cycles', () => {
    it('accumulates editCount across separate load/edit/unload cycles instead of resetting each time', async () => {
      // Every chat-channel IPC handler does its own self-contained
      // loadChannel() -> mutate -> unloadChannel() cycle (no "open channel"
      // session is kept around like notes have via note:open/note:unload).
      // If edit-rate tracking reset on every full unload, a channel could
      // never accumulate enough edits to cross the adaptive snapshot
      // threshold, no matter how many messages were posted one at a time -
      // this test drives exactly that scenario end to end.
      //
      // calculateSnapshotThreshold picks its threshold from edits-per-minute,
      // derived from real wall-clock deltas between cycles - under real CPU
      // contention (e.g. the full test suite running in parallel) those
      // deltas stretch out, editsPerMinute drops, and the threshold can climb
      // past what 10 cycles crosses, making the test flaky. Freezing the
      // clock and advancing it by a small, fixed amount per cycle keeps the
      // edit rate (and thus the threshold) deterministic regardless of how
      // fast the test actually runs.
      jest.useFakeTimers();
      try {
        const channelId = 'channel-tracking-test';
        for (let i = 0; i < 10; i++) {
          const doc = await manager.loadChannel(channelId, 'test-sd');
          doc.transact(() => {
            doc.getMap('test').set('i', i);
          });
          await manager.unloadChannel(channelId);
          jest.setSystemTime(Date.now() + 100);
        }

        await manager.flush();

        expect(mockStorageManager.saveChannelSnapshot).toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
