/**
 * ChannelStorageManager snapshot tests
 *
 * Covers periodic disk-snapshot creation + exponential-decay cleanup for chat
 * channels (gh#131 Phase 1). Channels have no SQLite cache (see
 * channel-storage-manager.ts's module doc), so "snapshot" here means a real
 * `.snapshot.zst` file under the channel's `snapshots/` directory, not a DB
 * row — unlike notes/tasks' `saveDbSnapshot`.
 */

import * as Y from 'yjs';
import { ChannelStorageManager } from '../channel-storage-manager.js';
import { createSnapshotFile, type VectorClockEntry } from '../binary-format.js';
import type { FileSystemAdapter, FileStats } from '../types.js';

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

  function createManager(fs: FileSystemAdapter): ChannelStorageManager {
    return new ChannelStorageManager(fs, profileId, instanceId);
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
});
