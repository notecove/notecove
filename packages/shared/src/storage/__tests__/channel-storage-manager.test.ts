/**
 * ChannelStorageManager tests
 *
 * Covers periodic disk-snapshot creation + exponential-decay cleanup for chat
 * channels (gh#131 Phase 1), plus the SQLite DB-cache fast path (gh#131,
 * wiring the `chat_channel_sync_state` table). The disk `.snapshot.zst` file
 * under the channel's `snapshots/` directory is the cross-device tier; the
 * DB cache (`loadChannelFromCache`/`saveDbSnapshot`) is the local-only tier.
 */

import * as Y from 'yjs';
import { ChannelStorageManager, type ChatChannelSyncStateDb } from '../channel-storage-manager.js';
import { createLogFile, createSnapshotFile, type VectorClockEntry } from '../binary-format.js';
import type { FileSystemAdapter, FileStats } from '../types.js';
import type { ChatChannelSyncState } from '../../database/schema.js';

function createMockDb(): ChatChannelSyncStateDb & {
  states: Map<string, ChatChannelSyncState>;
} {
  const states = new Map<string, ChatChannelSyncState>();

  return {
    states,

    async getChatChannelSyncState(
      channelId: string,
      sdId: string
    ): Promise<ChatChannelSyncState | null> {
      return states.get(`${sdId}:${channelId}`) || null;
    },

    async upsertChatChannelSyncState(state: ChatChannelSyncState): Promise<void> {
      states.set(`${state.sdId}:${state.channelId}`, state);
    },
  };
}

function createMockFs(): FileSystemAdapter & {
  files: Map<string, Uint8Array>;
  directories: Set<string>;
} {
  const files = new Map<string, Uint8Array>();
  const directories = new Set<string>();

  return {
    files,
    directories,

    async exists(path: string): Promise<boolean> {
      return files.has(path) || directories.has(path);
    },

    async mkdir(path: string): Promise<void> {
      directories.add(path);
    },

    async readFile(path: string): Promise<Uint8Array> {
      const data = files.get(path);
      if (!data) throw new Error(`ENOENT: ${path}`);
      return data;
    },

    async writeFile(path: string, data: Uint8Array): Promise<void> {
      files.set(path, data);
    },

    async appendFile(path: string, data: Uint8Array): Promise<void> {
      const existing = files.get(path) || new Uint8Array(0);
      const newData = new Uint8Array(existing.length + data.length);
      newData.set(existing, 0);
      newData.set(data, existing.length);
      files.set(path, newData);
    },

    async deleteFile(path: string): Promise<void> {
      files.delete(path);
    },

    async listFiles(path: string): Promise<string[]> {
      const result: string[] = [];
      for (const filePath of files.keys()) {
        if (filePath.startsWith(path + '/')) {
          const filename = filePath.substring(path.length + 1);
          if (!filename.includes('/')) {
            result.push(filename);
          }
        }
      }
      return result;
    },

    joinPath(...segments: string[]): string {
      return segments.join('/');
    },

    basename(path: string): string {
      return path.split('/').pop() || '';
    },

    async stat(path: string): Promise<FileStats> {
      const data = files.get(path);
      if (!data) throw new Error(`ENOENT: ${path}`);
      return {
        size: data.length,
        mtimeMs: Date.now(),
        ctimeMs: Date.now(),
      };
    },
  };
}

function channelPaths(sdPath: string, channelId: string): { logs: string; snapshots: string } {
  return {
    logs: `${sdPath}/channels/${channelId}/logs`,
    snapshots: `${sdPath}/channels/${channelId}/snapshots`,
  };
}

/** Seed a pre-existing (old-format) snapshot file directly, bypassing SnapshotWriter. */
function seedSnapshotFile(
  fs: ReturnType<typeof createMockFs>,
  snapshotsDir: string,
  profileId: string,
  instanceId: string,
  timestamp: number,
  documentState: Uint8Array,
  vectorClock: VectorClockEntry[] = []
): void {
  const filename = `${profileId}.${instanceId}.${timestamp}.snapshot.zst`;
  const path = fs.joinPath(snapshotsDir, filename);
  fs.files.set(path, createSnapshotFile(vectorClock, documentState, true));
}

describe('ChannelStorageManager - snapshots', () => {
  const sdId = 'sd-1';
  const sdPath = '/storage/sd-1';
  const channelId = 'channel-abc';
  const profileId = 'profile-xyz';
  const instanceId = 'inst-xyz';

  function createManager(
    fs: FileSystemAdapter,
    db: ChatChannelSyncStateDb = createMockDb()
  ): ChannelStorageManager {
    return new ChannelStorageManager(fs, db, profileId, instanceId);
  }

  describe('saveSnapshot', () => {
    it('writes a .snapshot.zst file into the channel snapshots directory', async () => {
      const fs = createMockFs();
      const manager = createManager(fs);
      const paths = channelPaths(sdPath, channelId);

      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'hello channel');
      const encodedState = Y.encodeStateAsUpdate(doc);

      await manager.saveSnapshot(paths, encodedState, {});

      const files = await fs.listFiles(paths.snapshots);
      expect(files.length).toBeGreaterThanOrEqual(1);
      expect(files.some((f) => f.includes(profileId) && f.includes(instanceId))).toBe(true);
    });

    it('round-trips: a fresh load after a snapshot reconstructs the document state', async () => {
      const fs = createMockFs();
      const manager = createManager(fs);
      const paths = channelPaths(sdPath, channelId);

      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'hello from snapshot');
      const encodedState = Y.encodeStateAsUpdate(doc);

      await manager.saveSnapshot(paths, encodedState, {
        [instanceId]: { sequence: 5, offset: 123, file: 'some.crdtlog' },
      });

      // Fresh manager, no log files at all - state must come entirely from the snapshot.
      const freshManager = createManager(fs);
      const result = await freshManager.loadChannel(sdId, channelId, paths);

      expect(result.doc.getText('content').toString()).toBe('hello from snapshot');
      expect(result.vectorClock[instanceId]).toEqual({
        sequence: 5,
        offset: 123,
        file: 'some.crdtlog',
      });
      result.doc.destroy();
    });

    it('cleans up old snapshots using exponential-decay retention after writing', async () => {
      const fs = createMockFs();
      const manager = createManager(fs);
      const paths = channelPaths(sdPath, channelId);

      const doc = new Y.Doc();
      const encodedState = Y.encodeStateAsUpdate(doc);

      // Seed 5 old snapshots for the SAME instance, all within the current week,
      // at ascending timestamps a second apart. Per the decay policy (see
      // snapshot-cleanup.ts), within a single week bucket + single instance,
      // only the earliest-in-bucket and the most-recent-per-instance survive -
      // so after a 6th (new) snapshot is written and cleanup runs, the 5 old
      // ones should collapse down to just the earliest.
      const now = Date.now();
      for (let i = 0; i < 5; i++) {
        seedSnapshotFile(
          fs,
          paths.snapshots,
          profileId,
          instanceId,
          now - (5 - i) * 1000,
          encodedState
        );
      }
      expect((await fs.listFiles(paths.snapshots)).length).toBe(5);

      await manager.saveSnapshot(paths, encodedState, {});

      const filesAfter = await fs.listFiles(paths.snapshots);
      // 5 old + 1 new = 6 candidates; decay must have deleted at least the
      // middle ones, leaving far fewer than 6.
      expect(filesAfter.length).toBeLessThan(6);
      expect(filesAfter.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('DB cache (loadChannelFromCache / saveDbSnapshot)', () => {
    it('returns null from loadChannelFromCache when no cache entry exists', async () => {
      const fs = createMockFs();
      const manager = createManager(fs);
      const paths = channelPaths(sdPath, channelId);

      const result = await manager.loadChannelFromCache(sdId, channelId, paths);

      expect(result).toBeNull();
    });

    it('round-trips: saveDbSnapshot followed by loadChannelFromCache reconstructs the document', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const manager = createManager(fs, db);
      const paths = channelPaths(sdPath, channelId);

      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'hello from db cache');
      const encodedState = Y.encodeStateAsUpdate(doc);
      const vectorClock = { [instanceId]: { sequence: 3, offset: 42, file: 'some.crdtlog' } };

      await manager.saveDbSnapshot(sdId, channelId, encodedState, vectorClock);

      const result = await manager.loadChannelFromCache(sdId, channelId, paths);

      expect(result).not.toBeNull();
      expect(result?.doc.getText('content').toString()).toBe('hello from db cache');
      expect(result?.vectorClock[instanceId]).toEqual(vectorClock[instanceId]);
      result?.doc.destroy();
    });

    it('applies new log records on top of the cached state (cache-then-catchup)', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const manager = createManager(fs, db);
      const paths = channelPaths(sdPath, channelId);

      // Cached state (as if saved by an earlier loadChannel call).
      const cachedDoc = new Y.Doc();
      cachedDoc.clientID = 1;
      cachedDoc.getText('content').insert(0, 'Cached');
      const cachedState = Y.encodeStateAsUpdate(cachedDoc);

      const cachedVectorClock = {
        'inst-a': { sequence: 1, offset: 100, file: 'inst-a_500.crdtlog' },
      };

      await db.upsertChatChannelSyncState({
        channelId,
        sdId,
        vectorClock: JSON.stringify(cachedVectorClock),
        documentState: cachedState,
        updatedAt: Date.now(),
      });

      // A NEWER log file with additional records, written by another instance
      // after the cache was saved.
      const newDoc = new Y.Doc();
      newDoc.clientID = 2;
      Y.applyUpdate(newDoc, cachedState);
      newDoc.getText('content').insert(6, ' + New');
      const newUpdate = Y.encodeStateAsUpdate(newDoc, Y.encodeStateVector(cachedDoc));

      const logData = createLogFile([{ timestamp: 1000, sequence: 1, data: newUpdate }]);
      fs.directories.add(paths.logs);
      fs.directories.add(paths.snapshots);
      fs.files.set(`${paths.logs}/inst-b_1000.crdtlog`, logData);

      const result = await manager.loadChannelFromCache(sdId, channelId, paths);

      expect(result).not.toBeNull();
      expect(result?.doc.getText('content').toString()).toBe('Cached + New');
      result?.doc.destroy();
    });
  });
});
