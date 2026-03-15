/**
 * FolderStorageManager Tests
 *
 * Tests for loading and saving folder trees using the new append-only log format.
 */

import * as Y from 'yjs';
import { FolderStorageManager } from '../folder-storage-manager.js';
import { createLogFile, createSnapshotFile, type VectorClockEntry } from '../binary-format.js';
import type { FileSystemAdapter, FileStats } from '../types.js';
import type { FolderSyncState } from '../../database/schema.js';

// Mock FileSystemAdapter for testing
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

// Mock database operations for folder sync state
interface MockDbOperations {
  folderSyncStates: Map<string, FolderSyncState>;
  getFolderSyncState(sdId: string): Promise<FolderSyncState | null>;
  upsertFolderSyncState(state: FolderSyncState): Promise<void>;
}

function createMockDb(): MockDbOperations {
  const folderSyncStates = new Map<string, FolderSyncState>();

  return {
    folderSyncStates,

    async getFolderSyncState(sdId: string): Promise<FolderSyncState | null> {
      return folderSyncStates.get(sdId) || null;
    },

    async upsertFolderSyncState(state: FolderSyncState): Promise<void> {
      folderSyncStates.set(state.sdId, state);
    },
  };
}

// Helper to create folder paths
function createFolderPaths(sdPath: string): { logs: string; snapshots: string } {
  return {
    logs: `${sdPath}/folders/logs`,
    snapshots: `${sdPath}/folders/snapshots`,
  };
}

describe('FolderStorageManager', () => {
  const sdId = 'sd-123';
  const sdPath = '/storage/sd-123';
  const profileId = 'profile-xyz';
  const instanceId = 'inst-xyz';

  describe('loadFolderTree', () => {
    describe('from empty state', () => {
      it('should return empty doc when no files exist', async () => {
        const fs = createMockFs();
        const db = createMockDb();
        const paths = createFolderPaths(sdPath);

        fs.directories.add(paths.logs);
        fs.directories.add(paths.snapshots);

        const manager = new FolderStorageManager(fs, db, profileId, instanceId);
        const result = await manager.loadFolderTree(sdId, paths);

        expect(result.doc).toBeInstanceOf(Y.Doc);
        expect(result.vectorClock).toEqual({});
      });
    });

    describe('from logs only', () => {
      it('should load folder tree from log file', async () => {
        const fs = createMockFs();
        const db = createMockDb();
        const paths = createFolderPaths(sdPath);

        // Create a folder tree update
        const doc = new Y.Doc();
        const folders = doc.getMap('folders');
        const folder1 = new Y.Map();
        folder1.set('id', 'folder-1');
        folder1.set('name', 'Work');
        folder1.set('parentId', null);
        folder1.set('order', 0);
        folder1.set('deleted', false);
        folders.set('folder-1', folder1);

        const update = Y.encodeStateAsUpdate(doc);
        const timestamp = Date.now();
        const logData = createLogFile([{ timestamp, sequence: 1, data: update }]);

        fs.directories.add(paths.logs);
        fs.directories.add(paths.snapshots);
        fs.files.set(`${paths.logs}/inst-abc_${timestamp}.crdtlog`, logData);

        const manager = new FolderStorageManager(fs, db, profileId, instanceId);
        const result = await manager.loadFolderTree(sdId, paths);

        // Verify folder was loaded
        const resultFolders = result.doc.getMap('folders');
        expect(resultFolders.size).toBe(1);
        const loadedFolder = resultFolders.get('folder-1') as Y.Map<unknown>;
        expect(loadedFolder.get('name')).toBe('Work');
      });
    });

    describe('from snapshot + logs', () => {
      it('should load from snapshot and apply subsequent logs', async () => {
        const fs = createMockFs();
        const db = createMockDb();
        const paths = createFolderPaths(sdPath);

        // Create initial folder tree for snapshot
        const initialDoc = new Y.Doc();
        const initialFolders = initialDoc.getMap('folders');
        const folder1 = new Y.Map();
        folder1.set('id', 'folder-1');
        folder1.set('name', 'Work');
        folder1.set('parentId', null);
        folder1.set('order', 0);
        folder1.set('deleted', false);
        initialFolders.set('folder-1', folder1);
        const initialState = Y.encodeStateAsUpdate(initialDoc);

        // Create snapshot
        const snapshotVectorClock: VectorClockEntry[] = [
          { instanceId: 'inst-a', sequence: 1, offset: 100, filename: 'inst-a_1000.crdtlog' },
        ];
        const snapshotData = createSnapshotFile(snapshotVectorClock, initialState, true);

        // Create log with additional update (add second folder)
        const laterDoc = new Y.Doc();
        Y.applyUpdate(laterDoc, initialState);
        const laterFolders = laterDoc.getMap('folders');
        const folder2 = new Y.Map();
        folder2.set('id', 'folder-2');
        folder2.set('name', 'Personal');
        folder2.set('parentId', null);
        folder2.set('order', 1);
        folder2.set('deleted', false);
        laterFolders.set('folder-2', folder2);
        const laterUpdate = Y.encodeStateAsUpdate(laterDoc, Y.encodeStateVector(initialDoc));
        const logData = createLogFile([{ timestamp: 2000, sequence: 1, data: laterUpdate }]);

        fs.directories.add(paths.logs);
        fs.directories.add(paths.snapshots);
        fs.files.set(`${paths.snapshots}/inst-a_1000.snapshot`, snapshotData);
        fs.files.set(`${paths.logs}/inst-b_2000.crdtlog`, logData);

        const manager = new FolderStorageManager(fs, db, profileId, instanceId);
        const result = await manager.loadFolderTree(sdId, paths);

        // Verify both folders were loaded
        const resultFolders = result.doc.getMap('folders');
        expect(resultFolders.size).toBe(2);
        expect((resultFolders.get('folder-1') as Y.Map<unknown>).get('name')).toBe('Work');
        expect((resultFolders.get('folder-2') as Y.Map<unknown>).get('name')).toBe('Personal');
      });
    });

    describe('from cached DB state', () => {
      it('should load from DB cache when available', async () => {
        const fs = createMockFs();
        const db = createMockDb();
        const paths = createFolderPaths(sdPath);

        // Create cached state
        const doc = new Y.Doc();
        const folders = doc.getMap('folders');
        const folder1 = new Y.Map();
        folder1.set('id', 'folder-1');
        folder1.set('name', 'Cached Folder');
        folder1.set('parentId', null);
        folder1.set('order', 0);
        folder1.set('deleted', false);
        folders.set('folder-1', folder1);
        const documentState = Y.encodeStateAsUpdate(doc);

        const vectorClock = {
          'inst-a': { sequence: 5, offset: 500, file: 'inst-a_1000.crdtlog' },
        };

        db.folderSyncStates.set(sdId, {
          sdId,
          vectorClock: JSON.stringify(vectorClock),
          documentState,
          updatedAt: Date.now(),
        });

        fs.directories.add(paths.logs);
        fs.directories.add(paths.snapshots);

        const manager = new FolderStorageManager(fs, db, profileId, instanceId);
        const result = await manager.loadFolderTreeFromCache(sdId, paths);

        expect(result).not.toBeNull();
        const resultFolders = result!.doc.getMap('folders');
        expect((resultFolders.get('folder-1') as Y.Map<unknown>).get('name')).toBe('Cached Folder');
      });

      it('should return null when no cache exists', async () => {
        const fs = createMockFs();
        const db = createMockDb();
        const paths = createFolderPaths(sdPath);

        fs.directories.add(paths.logs);
        fs.directories.add(paths.snapshots);

        const manager = new FolderStorageManager(fs, db, profileId, instanceId);
        const result = await manager.loadFolderTreeFromCache(sdId, paths);

        expect(result).toBeNull();
      });
    });
  });

  describe('saveUpdate', () => {
    it('should append update to log file', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createFolderPaths(sdPath);

      fs.directories.add(paths.logs);
      fs.directories.add(paths.snapshots);

      const manager = new FolderStorageManager(fs, db, profileId, instanceId);

      // Create a folder update
      const doc = new Y.Doc();
      const folders = doc.getMap('folders');
      const folder1 = new Y.Map();
      folder1.set('id', 'folder-1');
      folder1.set('name', 'New Folder');
      folders.set('folder-1', folder1);
      const update = Y.encodeStateAsUpdate(doc);

      await manager.saveUpdate(sdId, paths, update);

      // Verify log file was created
      const logFiles = await fs.listFiles(paths.logs);
      expect(logFiles.length).toBe(1);
      expect(logFiles[0]).toMatch(new RegExp(`^${profileId}\\.${instanceId}\\.\\d+\\.crdtlog$`));
    });

    it('should increment sequence number', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createFolderPaths(sdPath);

      fs.directories.add(paths.logs);
      fs.directories.add(paths.snapshots);

      const manager = new FolderStorageManager(fs, db, profileId, instanceId);

      const doc = new Y.Doc();
      const update = Y.encodeStateAsUpdate(doc);

      const result1 = await manager.saveUpdate(sdId, paths, update);
      const result2 = await manager.saveUpdate(sdId, paths, update);

      expect(result1.sequence).toBe(1);
      expect(result2.sequence).toBe(2);
    });
  });

  describe('saveDbSnapshot', () => {
    it('should save document state to database', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createFolderPaths(sdPath);

      fs.directories.add(paths.logs);
      fs.directories.add(paths.snapshots);

      const manager = new FolderStorageManager(fs, db, profileId, instanceId);

      // Create folder tree to snapshot
      const doc = new Y.Doc();
      const folders = doc.getMap('folders');
      const folder1 = new Y.Map();
      folder1.set('id', 'folder-1');
      folder1.set('name', 'Snapshot Folder');
      folders.set('folder-1', folder1);

      const vectorClock = {
        'inst-a': { sequence: 3, offset: 300, file: 'inst-a_1000.crdtlog' },
      };

      await manager.saveDbSnapshot(sdId, doc, vectorClock);

      // Verify it was saved
      const saved = await db.getFolderSyncState(sdId);
      expect(saved).not.toBeNull();

      // Verify document can be loaded
      const loadedDoc = new Y.Doc();
      Y.applyUpdate(loadedDoc, saved!.documentState);
      const loadedFolders = loadedDoc.getMap('folders');
      expect((loadedFolders.get('folder-1') as Y.Map<unknown>).get('name')).toBe('Snapshot Folder');
    });
  });

  describe('BUG-1: offset calculation uses record.bytesRead', () => {
    it('should produce consistent offsets across write-read-write-read cycles', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createFolderPaths(sdPath);

      fs.directories.add(paths.logs);
      fs.directories.add(paths.snapshots);

      const manager = new FolderStorageManager(fs, db, profileId, instanceId);

      // Write 3 records
      const doc = new Y.Doc();
      const folders = doc.getMap('folders');
      for (let i = 1; i <= 3; i++) {
        const sv = Y.encodeStateVector(doc);
        folders.set(`folder-${i}`, `Folder ${i}`);
        const update = Y.encodeStateAsUpdate(doc, sv);
        await manager.saveUpdate(sdId, paths, update);
      }

      // Load from scratch — reads all 3 records, builds vector clock
      const loadResult1 = await manager.loadFolderTree(sdId, paths);
      expect(loadResult1.vectorClock[instanceId]!.sequence).toBe(3);

      // Save the vector clock to DB
      await manager.saveDbSnapshot(sdId, loadResult1.doc, loadResult1.vectorClock);

      // Write a 4th record
      const sv4 = Y.encodeStateVector(doc);
      folders.set('folder-4', 'Folder 4');
      const update4 = Y.encodeStateAsUpdate(doc, sv4);
      await manager.saveUpdate(sdId, paths, update4);

      // Load from cache — should correctly skip records 1-3 and only read record 4
      // If the offset is wrong (old BUG: data.length + 20), the reader would either:
      // - Start at a wrong position and fail to read, or
      // - Re-read records already seen
      const manager2 = new FolderStorageManager(fs, db, profileId, instanceId);
      const loadResult2 = await manager2.loadFolderTreeFromCache(sdId, paths);
      expect(loadResult2).not.toBeNull();

      // Should have all 4 folders
      const loadedFolders = loadResult2!.doc.getMap('folders');
      expect(loadedFolders.get('folder-1')).toBe('Folder 1');
      expect(loadedFolders.get('folder-4')).toBe('Folder 4');

      // Sequence should now be 4
      expect(loadResult2!.vectorClock[instanceId]!.sequence).toBe(4);
    });

    it('should produce offsets matching other storage managers (using bytesRead)', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createFolderPaths(sdPath);

      fs.directories.add(paths.logs);
      fs.directories.add(paths.snapshots);

      const manager = new FolderStorageManager(fs, db, profileId, instanceId);

      // Write a record with known data size
      const doc = new Y.Doc();
      const folders = doc.getMap('folders');
      folders.set('test', 'value');
      const update = Y.encodeStateAsUpdate(doc);
      await manager.saveUpdate(sdId, paths, update);

      // Load and check the offset
      const loadResult = await manager.loadFolderTree(sdId, paths);
      const offset = loadResult.vectorClock[instanceId]!.offset;

      // The offset should NOT be data.length + 20 (the old buggy calculation)
      // It should be calculated from the actual binary record size including varint headers
      expect(offset).not.toBe(update.length + 20);
      // It should be greater than just the data length (includes header + varints)
      expect(offset).toBeGreaterThan(update.length);
    });
  });

  describe('BUG-2: truncation errors are handled gracefully', () => {
    it('should not throw on truncated log file (per Storage Tenets)', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createFolderPaths(sdPath);

      fs.directories.add(paths.logs);
      fs.directories.add(paths.snapshots);

      const manager = new FolderStorageManager(fs, db, profileId, instanceId);

      // Write a valid record
      const doc = new Y.Doc();
      const folders = doc.getMap('folders');
      folders.set('folder-1', 'Test');
      const update = Y.encodeStateAsUpdate(doc);
      await manager.saveUpdate(sdId, paths, update);

      // Corrupt the log file by truncating it mid-record
      const logFiles = await fs.listFiles(paths.logs);
      expect(logFiles.length).toBe(1);
      const logPath = fs.joinPath(paths.logs, logFiles[0]!);
      const fullData = await fs.readFile(logPath);
      // Truncate: keep header + partial record
      const truncated = fullData.slice(0, Math.floor(fullData.length * 0.6));
      await fs.writeFile(logPath, truncated);

      // Loading should NOT throw — per Storage Tenets, truncation is expected
      // during iCloud sync. Apply what we can and continue.
      const manager2 = new FolderStorageManager(fs, db, profileId, instanceId);
      const result = await manager2.loadFolderTree(sdId, paths);
      expect(result.doc).toBeInstanceOf(Y.Doc);
    });
  });

  describe('finalize', () => {
    it('should finalize all log writers', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths1 = createFolderPaths('/storage/sd-1');
      const paths2 = createFolderPaths('/storage/sd-2');

      fs.directories.add(paths1.logs);
      fs.directories.add(paths2.logs);

      const manager = new FolderStorageManager(fs, db, profileId, instanceId);

      // Create writers by saving updates
      const doc = new Y.Doc();
      const update = Y.encodeStateAsUpdate(doc);

      await manager.saveUpdate('sd-1', paths1, update);
      await manager.saveUpdate('sd-2', paths2, update);

      // Finalize all
      await manager.finalize();

      // No errors should occur
    });
  });
});
