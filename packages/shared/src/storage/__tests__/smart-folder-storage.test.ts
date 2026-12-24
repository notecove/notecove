/**
 * SmartFolderStorage Tests
 *
 * Tests for the smart folder CRDT storage manager following the ProjectsStorage pattern.
 * Verifies load/save/cache/snapshot operations for singleton CRDT docs per SD.
 */

import * as Y from 'yjs';
import {
  SmartFolderStorage,
  type SmartFolderSyncStateDb,
  type SmartFolderPaths,
} from '../smart-folder-storage';
import type { FileSystemAdapter } from '../types';
import { LogWriter } from '../log-writer';
import { LogReader } from '../log-reader';

// ============================================================================
// Mock filesystem
// ============================================================================

function createMockFs(): FileSystemAdapter {
  const files = new Map<string, Uint8Array>();
  const dirs = new Set<string>();

  return {
    exists: async (path: string) => files.has(path) || dirs.has(path),
    mkdir: async (dir: string) => {
      dirs.add(dir);
    },
    readFile: async (path: string) => {
      const data = files.get(path);
      if (!data) throw new Error(`File not found: ${path}`);
      return data;
    },
    writeFile: async (path: string, data: Uint8Array) => {
      files.set(path, data);
    },
    appendFile: async (path: string, data: Uint8Array) => {
      const existing = files.get(path);
      if (existing) {
        const merged = new Uint8Array(existing.length + data.length);
        merged.set(existing);
        merged.set(data, existing.length);
        files.set(path, merged);
      } else {
        files.set(path, new Uint8Array(data));
      }
    },
    deleteFile: async (path: string) => {
      files.delete(path);
    },
    listFiles: async (dir: string) => {
      const result: string[] = [];
      for (const key of files.keys()) {
        if (key.startsWith(dir + '/')) {
          // Return just the filename (basename), not full path
          const relative = key.slice(dir.length + 1);
          if (!relative.includes('/')) {
            result.push(relative);
          }
        }
      }
      return result;
    },
    joinPath: (...parts: string[]) => parts.join('/'),
    basename: (path: string) => path.split('/').pop() || '',
    stat: async (path: string) => {
      const data = files.get(path);
      if (!data) throw new Error(`File not found: ${path}`);
      return { size: data.length, mtimeMs: Date.now(), ctimeMs: Date.now() };
    },
  };
}

// ============================================================================
// Mock DB
// ============================================================================

function createMockDb(): SmartFolderSyncStateDb & {
  store: Map<
    string,
    { sdId: string; vectorClock: string; documentState: Uint8Array; updatedAt: number }
  >;
} {
  const store = new Map<
    string,
    { sdId: string; vectorClock: string; documentState: Uint8Array; updatedAt: number }
  >();

  return {
    store,
    getSmartFolderSyncState: async (sdId: string) => {
      return store.get(sdId) || null;
    },
    upsertSmartFolderSyncState: async (state: {
      sdId: string;
      vectorClock: string;
      documentState: Uint8Array;
      updatedAt: number;
    }) => {
      store.set(state.sdId, state);
    },
  };
}

// ============================================================================
// Helper: create a Yjs update with some data
// ============================================================================

function createTestUpdate(key: string, value: string): Uint8Array {
  const doc = new Y.Doc();
  const map = doc.getMap('smartFolders');
  map.set(key, value);
  return Y.encodeStateAsUpdate(doc);
}

// ============================================================================
// Tests
// ============================================================================

describe('SmartFolderStorage', () => {
  const sdId = 'test-sd-1';
  const profileId = 'test-profile';
  const instanceId = 'test-instance';
  const paths: SmartFolderPaths = {
    logs: '/sd/virtual-folders/logs',
    snapshots: '/sd/virtual-folders/snapshots',
  };

  let fs: FileSystemAdapter;
  let db: ReturnType<typeof createMockDb>;
  let storage: SmartFolderStorage;

  beforeEach(() => {
    fs = createMockFs();
    db = createMockDb();
    storage = new SmartFolderStorage(fs, db, profileId, instanceId);
  });

  describe('loadSmartFolders', () => {
    it('should return empty doc when no logs or snapshots exist', async () => {
      const result = await storage.loadSmartFolders(sdId, paths);

      expect(result.doc).toBeInstanceOf(Y.Doc);
      expect(result.vectorClock).toEqual({});
    });

    it('should load from log files', async () => {
      // Write a log record using LogWriter
      const writer = new LogWriter(paths.logs, profileId, instanceId, fs);
      const update = createTestUpdate('folder-1', 'test-value');
      await writer.appendRecord(Date.now(), 1, update);
      await writer.finalize();

      const result = await storage.loadSmartFolders(sdId, paths);

      const map = result.doc.getMap('smartFolders');
      expect(map.get('folder-1')).toBe('test-value');
    });
  });

  describe('loadSmartFoldersFromCache', () => {
    it('should return null when no cache exists', async () => {
      const result = await storage.loadSmartFoldersFromCache(sdId, paths);
      expect(result).toBeNull();
    });

    it('should load from DB cache', async () => {
      // Create a doc and save to cache
      const doc = new Y.Doc();
      const map = doc.getMap('smartFolders');
      map.set('cached-folder', 'cached-value');
      const state = Y.encodeStateAsUpdate(doc);

      db.store.set(sdId, {
        sdId,
        vectorClock: JSON.stringify({}),
        documentState: state,
        updatedAt: Date.now(),
      });

      const result = await storage.loadSmartFoldersFromCache(sdId, paths);

      expect(result).not.toBeNull();
      const loadedMap = result!.doc.getMap('smartFolders');
      expect(loadedMap.get('cached-folder')).toBe('cached-value');
    });

    it('should apply new logs on top of cache', async () => {
      // Save initial state to cache
      const doc = new Y.Doc();
      const map = doc.getMap('smartFolders');
      map.set('cached-folder', 'cached-value');
      const state = Y.encodeStateAsUpdate(doc);

      db.store.set(sdId, {
        sdId,
        vectorClock: JSON.stringify({}),
        documentState: state,
        updatedAt: Date.now(),
      });

      // Write a new log record AFTER cache
      const writer = new LogWriter(paths.logs, profileId, instanceId, fs);
      const newUpdate = createTestUpdate('new-folder', 'new-value');
      await writer.appendRecord(Date.now(), 1, newUpdate);
      await writer.finalize();

      const result = await storage.loadSmartFoldersFromCache(sdId, paths);

      expect(result).not.toBeNull();
      const loadedMap = result!.doc.getMap('smartFolders');
      expect(loadedMap.get('cached-folder')).toBe('cached-value');
      expect(loadedMap.get('new-folder')).toBe('new-value');
    });
  });

  describe('saveUpdate', () => {
    it('should write update to log and return sequence info', async () => {
      const update = createTestUpdate('folder-1', 'test');

      const result = await storage.saveUpdate(sdId, paths, update);

      expect(result.sequence).toBe(1);
      expect(result.offset).toBeGreaterThan(0);
      expect(result.file).toBeTruthy();
    });

    it('should increment sequence numbers', async () => {
      const update1 = createTestUpdate('folder-1', 'v1');
      const update2 = createTestUpdate('folder-2', 'v2');

      const result1 = await storage.saveUpdate(sdId, paths, update1);
      const result2 = await storage.saveUpdate(sdId, paths, update2);

      expect(result1.sequence).toBe(1);
      expect(result2.sequence).toBe(2);
    });

    it('should produce loadable log records', async () => {
      const update = createTestUpdate('folder-1', 'persisted');

      await storage.saveUpdate(sdId, paths, update);

      // Load from fresh storage instance
      const storage2 = new SmartFolderStorage(fs, db, profileId, 'instance-2');
      const result = await storage2.loadSmartFolders(sdId, paths);
      const map = result.doc.getMap('smartFolders');
      expect(map.get('folder-1')).toBe('persisted');
    });
  });

  describe('saveDbSnapshot', () => {
    it('should save document state to database', async () => {
      const doc = new Y.Doc();
      const map = doc.getMap('smartFolders');
      map.set('snapshot-folder', 'snapshot-value');

      const vectorClock = { [instanceId]: { sequence: 5, offset: 100, file: 'test.crdtlog' } };

      await storage.saveDbSnapshot(sdId, doc, vectorClock);

      const cached = await db.getSmartFolderSyncState(sdId);
      expect(cached).not.toBeNull();
      expect(cached!.sdId).toBe(sdId);
      expect(JSON.parse(cached!.vectorClock)).toEqual(vectorClock);

      // Verify the saved state can be loaded
      const loadedDoc = new Y.Doc();
      Y.applyUpdate(loadedDoc, cached!.documentState);
      const loadedMap = loadedDoc.getMap('smartFolders');
      expect(loadedMap.get('snapshot-folder')).toBe('snapshot-value');
    });
  });

  describe('sequence continuation', () => {
    it('should continue sequence from vector clock after reload', async () => {
      // Write some updates
      const update1 = createTestUpdate('f1', 'v1');
      const update2 = createTestUpdate('f2', 'v2');
      await storage.saveUpdate(sdId, paths, update1);
      await storage.saveUpdate(sdId, paths, update2);

      // Create a new storage instance (simulating app restart)
      const storage2 = new SmartFolderStorage(fs, db, profileId, instanceId);
      const loaded = await storage2.loadSmartFolders(sdId, paths);

      // Vector clock should have sequence 2
      expect(loaded.vectorClock[instanceId]?.sequence).toBe(2);

      // Next write should be sequence 3, not 1
      const update3 = createTestUpdate('f3', 'v3');
      const result = await storage2.saveUpdate(sdId, paths, update3);
      expect(result.sequence).toBe(3);
    });
  });

  describe('getLogWriter', () => {
    it('should return a LogWriter', () => {
      const writer = storage.getLogWriter(sdId, paths);
      expect(writer).toBeInstanceOf(LogWriter);
    });

    it('should reuse the same writer for the same sdId', () => {
      const writer1 = storage.getLogWriter(sdId, paths);
      const writer2 = storage.getLogWriter(sdId, paths);
      expect(writer1).toBe(writer2);
    });
  });

  describe('finalize', () => {
    it('should finalize all log writers', async () => {
      // Create writers
      storage.getLogWriter('sd-1', { logs: '/sd1/logs', snapshots: '/sd1/snaps' });
      storage.getLogWriter('sd-2', { logs: '/sd2/logs', snapshots: '/sd2/snaps' });

      // Should not throw
      await storage.finalize();
    });
  });
});
