/**
 * Tests for SnapshotManager's chat-channel support: periodic snapshot creation
 * for loaded channels, using the same adaptive-threshold/in-progress-guard
 * machinery as notes/tasks, but writing real disk snapshots (via
 * AppendLogManager.saveChannelSnapshot) rather than a DB row.
 */

import { ChannelDoc } from '@shared/crdt';
import { SnapshotManager } from '../snapshot-manager';
import type { DocumentState, ChannelDocState } from '../types';
import type { AppendLogManager } from '@shared/storage';

function createMockStorageManager(): jest.Mocked<AppendLogManager> & {
  saveChannelSnapshot: jest.Mock;
} {
  return {
    saveNoteSnapshot: jest.fn().mockResolvedValue(undefined),
    saveTaskSnapshot: jest.fn().mockResolvedValue(undefined),
    saveChannelSnapshot: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<AppendLogManager> & { saveChannelSnapshot: jest.Mock };
}

function createChannelState(overrides: Partial<ChannelDocState> = {}): ChannelDocState {
  const channelDoc = new ChannelDoc('channel-1');
  const now = Date.now();
  return {
    doc: channelDoc,
    sdId: 'sd-1',
    refCount: 1,
    editCount: 0,
    lastSnapshotCheck: now,
    lastSnapshotCreated: now,
    snapshotInProgress: false,
    ...overrides,
  };
}

describe('SnapshotManager - chat channels', () => {
  let documents: Map<string, DocumentState>;
  let applyUpdateQueues: Map<string, Promise<void>>;
  let channelDocs: Map<string, ChannelDocState>;
  let storageManager: ReturnType<typeof createMockStorageManager>;
  let manager: SnapshotManager;

  beforeEach(() => {
    documents = new Map();
    applyUpdateQueues = new Map();
    channelDocs = new Map();
    storageManager = createMockStorageManager();
    manager = new SnapshotManager(documents, applyUpdateQueues, storageManager, channelDocs);
  });

  afterEach(() => {
    manager.destroy();
  });

  describe('checkAndCreateChannelSnapshot', () => {
    it('does nothing for a channel that is not loaded', () => {
      expect(() => manager.checkAndCreateChannelSnapshot('missing-channel')).not.toThrow();
      expect(storageManager.saveChannelSnapshot).not.toHaveBeenCalled();
    });

    it('does not create a snapshot below the edit threshold', () => {
      const state = createChannelState({ editCount: 1 });
      channelDocs.set('channel-1', state);

      manager.checkAndCreateChannelSnapshot('channel-1');

      expect(storageManager.saveChannelSnapshot).not.toHaveBeenCalled();
    });

    it('creates a snapshot once the edit threshold is exceeded and resets edit tracking', async () => {
      const state = createChannelState({
        editCount: 1000,
        lastSnapshotCheck: Date.now() - 60 * 60 * 1000,
        lastSnapshotCreated: Date.now() - 60 * 60 * 1000,
      });
      channelDocs.set('channel-1', state);
      state.doc.doc.getText('content').insert(0, 'hello');

      manager.checkAndCreateChannelSnapshot('channel-1');

      // Snapshot creation is queued async - wait for it to settle.
      await Promise.all(applyUpdateQueues.values());

      expect(storageManager.saveChannelSnapshot).toHaveBeenCalledTimes(1);
      const [sdId, channelId, encodedState] = storageManager.saveChannelSnapshot.mock.calls[0] as [
        string,
        string,
        Uint8Array,
      ];
      expect(sdId).toBe('sd-1');
      expect(channelId).toBe('channel-1');
      expect(encodedState).toBeInstanceOf(Uint8Array);

      expect(state.editCount).toBe(0);
      expect(state.snapshotInProgress).toBe(false);
    });

    it('does not start a second snapshot while one is already in progress', () => {
      const state = createChannelState({ editCount: 1000, snapshotInProgress: true });
      channelDocs.set('channel-1', state);

      manager.checkAndCreateChannelSnapshot('channel-1');

      expect(storageManager.saveChannelSnapshot).not.toHaveBeenCalled();
    });
  });

  describe('periodic checking', () => {
    it('checks loaded channels (not just notes) on the periodic timer', async () => {
      jest.useFakeTimers();
      try {
        const state = createChannelState({
          editCount: 1000,
          lastSnapshotCheck: Date.now() - 60 * 60 * 1000,
          lastSnapshotCreated: Date.now() - 60 * 60 * 1000,
        });
        channelDocs.set('channel-1', state);

        manager.startPeriodicSnapshotChecker();
        await jest.advanceTimersByTimeAsync(10 * 60 * 1000 + 1);

        expect(storageManager.saveChannelSnapshot).toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('flush', () => {
    it('waits for in-flight channel snapshot operations', async () => {
      const state = createChannelState({
        editCount: 1000,
        lastSnapshotCheck: Date.now() - 60 * 60 * 1000,
        lastSnapshotCreated: Date.now() - 60 * 60 * 1000,
      });
      channelDocs.set('channel-1', state);

      let resolveSave: (() => void) | undefined;
      storageManager.saveChannelSnapshot.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            resolveSave = resolve;
          })
      );

      manager.checkAndCreateChannelSnapshot('channel-1');
      expect(state.snapshotInProgress).toBe(true);

      const flushPromise = manager.flush(new Set());
      let flushed = false;
      void flushPromise.then(() => {
        flushed = true;
      });

      await Promise.resolve();
      await Promise.resolve();
      expect(flushed).toBe(false);

      resolveSave?.();
      await flushPromise;
      expect(flushed).toBe(true);
    });
  });

  describe('flushSnapshots', () => {
    it('creates shutdown snapshots for channels with unsaved edits', async () => {
      const state = createChannelState({ editCount: 5 });
      channelDocs.set('channel-1', state);
      state.doc.doc.getText('content').insert(0, 'unsaved edit');

      await manager.flushSnapshots();

      expect(storageManager.saveChannelSnapshot).toHaveBeenCalledWith(
        'sd-1',
        'channel-1',
        expect.any(Uint8Array)
      );
      expect(state.editCount).toBe(0);
    });

    it('skips channels with no unsaved edits', async () => {
      const state = createChannelState({ editCount: 0 });
      channelDocs.set('channel-1', state);

      await manager.flushSnapshots();

      expect(storageManager.saveChannelSnapshot).not.toHaveBeenCalled();
    });
  });

  describe('getPendingSnapshotCount', () => {
    it('counts channels with unsaved edits alongside notes', () => {
      channelDocs.set('channel-1', createChannelState({ editCount: 3 }));
      channelDocs.set('channel-2', createChannelState({ editCount: 0 }));

      expect(manager.getPendingSnapshotCount()).toBe(1);
    });
  });
});
