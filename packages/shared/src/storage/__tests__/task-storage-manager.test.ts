/**
 * TaskStorageManager Tests
 *
 * Tests for task storage with append-only logs, snapshots, and vector clocks.
 * Mirrors the structure of note-storage-manager.test.ts.
 */

import * as Y from 'yjs';
import { TaskStorageManager } from '../task-storage-manager.js';
import { createLogFile, createSnapshotFile, type VectorClockEntry } from '../binary-format.js';
import type { FileSystemAdapter, FileStats, TaskLogPaths } from '../types.js';
import type { TaskSyncState } from '../../database/schema.js';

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

// Mock database operations for sync state
interface MockDbOperations {
  taskSyncStates: Map<string, TaskSyncState>;
  getTaskSyncState(taskId: string, sdId: string): Promise<TaskSyncState | null>;
  upsertTaskSyncState(state: TaskSyncState): Promise<void>;
}

function createMockDb(): MockDbOperations {
  const taskSyncStates = new Map<string, TaskSyncState>();

  return {
    taskSyncStates,

    async getTaskSyncState(taskId: string, sdId: string): Promise<TaskSyncState | null> {
      const key = `${sdId}:${taskId}`;
      return taskSyncStates.get(key) || null;
    },

    async upsertTaskSyncState(state: TaskSyncState): Promise<void> {
      const key = `${state.sdId}:${state.taskId}`;
      taskSyncStates.set(key, state);
    },
  };
}

// Helper to create a Yjs update
function createYjsUpdate(taskId: string, content: string): { doc: Y.Doc; update: Uint8Array } {
  const doc = new Y.Doc();
  doc.clientID = Math.floor(Math.random() * 1000000);
  const text = doc.getText('content');
  text.insert(0, content);
  const update = Y.encodeStateAsUpdate(doc);
  return { doc, update };
}

describe('TaskStorageManager', () => {
  let fs: ReturnType<typeof createMockFs>;
  let db: MockDbOperations;
  let manager: TaskStorageManager;
  const profileId = 'test-profile';
  const instanceId = 'test-instance';
  const sdId = 'test-sd';
  const taskId = 'test-task-123';

  beforeEach(() => {
    fs = createMockFs();
    db = createMockDb();
    manager = new TaskStorageManager(fs, db, profileId, instanceId);
  });

  describe('loadTask', () => {
    it('should load task from empty storage', async () => {
      const paths = {
        logs: '/sd/tasks/logs',
        snapshots: '/sd/tasks/snapshots',
      };

      const result = await manager.loadTask(sdId, taskId, paths);

      expect(result.doc).toBeDefined();
      expect(result.vectorClock).toEqual({});
    });

    it('should load task from log files', async () => {
      const paths = {
        logs: '/sd/tasks/logs',
        snapshots: '/sd/tasks/snapshots',
      };

      fs.directories.add(paths.logs);
      fs.directories.add(paths.snapshots);

      // Create a log file with one update
      const { doc, update } = createYjsUpdate(taskId, 'Task content');
      const timestamp = 1000;

      const logData = createLogFile([{ timestamp, sequence: 1, data: update }]);
      fs.files.set(`${paths.logs}/${profileId}.${instanceId}.${timestamp}.crdtlog`, logData);

      // Load task
      const result = await manager.loadTask(sdId, taskId, paths);

      doc.destroy();

      // Verify content was loaded
      const loadedContent = result.doc.getText('content').toString();
      expect(loadedContent).toBe('Task content');
      expect(result.vectorClock[instanceId]).toEqual({
        sequence: 1,
        offset: expect.any(Number),
        file: expect.stringContaining('.crdtlog'),
      });

      result.doc.destroy();
      doc.destroy();
    });

    it('should apply multiple log records in sequence', async () => {
      const paths = {
        logs: '/sd/tasks/logs',
        snapshots: '/sd/tasks/snapshots',
      };

      fs.directories.add(paths.logs);
      fs.directories.add(paths.snapshots);

      // Create two separate updates
      const doc = new Y.Doc();

      // Update 1: Insert text
      doc.getText('content').insert(0, 'First');
      const update1 = Y.encodeStateAsUpdate(doc);

      // Update 2: Insert more text
      doc.getText('content').insert(5, ' Second');
      const update2 = Y.encodeStateAsUpdate(doc);

      // Write log file with both updates
      const logData = createLogFile([
        { timestamp: 1000, sequence: 1, data: update1 },
        { timestamp: 1001, sequence: 2, data: update2 },
      ]);
      fs.files.set(`${paths.logs}/${profileId}.${instanceId}.1000.crdtlog`, logData);

      // Load task
      const result = await manager.loadTask(sdId, taskId, paths);

      // Verify all updates were applied
      const loadedContent = result.doc.getText('content').toString();
      expect(loadedContent).toBe('First Second');
      expect(result.vectorClock[instanceId]?.sequence).toBe(2);

      result.doc.destroy();
      doc.destroy();
    });
  });

  describe('loadTaskFromCache', () => {
    it('should return null when no cache exists', async () => {
      const paths = {
        logs: '/sd/tasks/logs',
        snapshots: '/sd/tasks/snapshots',
      };

      const result = await manager.loadTaskFromCache(sdId, taskId, paths);

      expect(result).toBeNull();
    });

    it('should load task from cache and apply new logs', async () => {
      const paths = {
        logs: '/sd/tasks/logs',
        snapshots: '/sd/tasks/snapshots',
      };

      fs.directories.add(paths.logs);
      fs.directories.add(paths.snapshots);

      // Create initial state and save to cache
      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'Cached content');
      const cachedState = Y.encodeStateAsUpdate(doc);

      await db.upsertTaskSyncState({
        taskId,
        sdId,
        vectorClock: JSON.stringify({}),
        documentState: cachedState,
        updatedAt: Date.now(),
      });

      // Create a new update
      doc.getText('content').insert(14, ' + New');
      const update = Y.encodeStateAsUpdate(doc);

      // Write log file with the new update
      const logData = createLogFile([{ timestamp: Date.now(), sequence: 1, data: update }]);
      fs.files.set(`${paths.logs}/${profileId}.${instanceId}.${Date.now()}.crdtlog`, logData);

      // Load from cache
      const result = await manager.loadTaskFromCache(sdId, taskId, paths);

      expect(result).not.toBeNull();
      const loadedContent = result!.doc.getText('content').toString();
      expect(loadedContent).toBe('Cached content + New');

      result!.doc.destroy();
      doc.destroy();
    });
  });

  describe('saveUpdate', () => {
    it('should write update to log file', async () => {
      const paths = {
        logs: '/sd/tasks/logs',
        snapshots: '/sd/tasks/snapshots',
      };

      await fs.mkdir(paths.logs);

      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'Test content');
      const update = Y.encodeStateAsUpdate(doc);

      const result = await manager.saveUpdate(sdId, taskId, paths, update);

      expect(result.sequence).toBe(1);
      expect(result.offset).toBeGreaterThan(0);
      expect(result.file).toContain('.crdtlog');

      doc.destroy();
    });

    it('should increment sequence numbers', async () => {
      const paths = {
        logs: '/sd/tasks/logs',
        snapshots: '/sd/tasks/snapshots',
      };

      await fs.mkdir(paths.logs);

      const doc = new Y.Doc();
      const update1 = Y.encodeStateAsUpdate(doc);
      const update2 = Y.encodeStateAsUpdate(doc);

      const result1 = await manager.saveUpdate(sdId, taskId, paths, update1);
      const result2 = await manager.saveUpdate(sdId, taskId, paths, update2);

      expect(result1.sequence).toBe(1);
      expect(result2.sequence).toBe(2);

      doc.destroy();
    });

    it('should serialize concurrent writes using queue', async () => {
      const paths = {
        logs: '/sd/tasks/logs',
        snapshots: '/sd/tasks/snapshots',
      };

      await fs.mkdir(paths.logs);

      const doc = new Y.Doc();
      const updates = Array.from({ length: 10 }, () => Y.encodeStateAsUpdate(doc));

      // Fire all writes concurrently
      const promises = updates.map((update) => manager.saveUpdate(sdId, taskId, paths, update));
      const results = await Promise.all(promises);

      // Verify sequences are strictly increasing (no gaps, no duplicates)
      const sequences = results.map((r) => r.sequence);
      expect(sequences).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

      doc.destroy();
    });
  });

  describe('saveDbSnapshot', () => {
    it('should save snapshot to database', async () => {
      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'Snapshot content');
      const encodedState = Y.encodeStateAsUpdate(doc);
      const vectorClock = { [instanceId]: { sequence: 5, offset: 100, file: 'test.crdtlog' } };

      await manager.saveDbSnapshot(sdId, taskId, encodedState, vectorClock);

      const cached = await db.getTaskSyncState(taskId, sdId);
      expect(cached).not.toBeNull();
      expect(cached!.taskId).toBe(taskId);
      expect(cached!.sdId).toBe(sdId);
      expect(JSON.parse(cached!.vectorClock)).toEqual(vectorClock);
      expect(cached!.documentState).toEqual(encodedState);

      doc.destroy();
    });
  });

  describe('finalize', () => {
    it('should finalize all log writers', async () => {
      const paths1 = { logs: '/sd/tasks1/logs', snapshots: '/sd/tasks1/snapshots' };
      const paths2 = { logs: '/sd/tasks2/logs', snapshots: '/sd/tasks2/snapshots' };

      await fs.mkdir(paths1.logs);
      await fs.mkdir(paths2.logs);

      const doc = new Y.Doc();
      const update = Y.encodeStateAsUpdate(doc);

      // Write to two different tasks
      await manager.saveUpdate(sdId, 'task1', paths1, update);
      await manager.saveUpdate(sdId, 'task2', paths2, update);

      // Finalize should not throw
      await expect(manager.finalize()).resolves.not.toThrow();

      doc.destroy();
    });
  });

  describe('vector clock management', () => {
    it('should track vector clock across multiple instances', async () => {
      const paths = {
        logs: '/sd/tasks/logs',
        snapshots: '/sd/tasks/snapshots',
      };

      fs.directories.add(paths.logs);
      fs.directories.add(paths.snapshots);

      // Create log from first instance
      const doc1 = new Y.Doc();
      doc1.getText('content').insert(0, 'Instance 1');
      const update1 = Y.encodeStateAsUpdate(doc1);

      const logData1 = createLogFile([{ timestamp: 1000, sequence: 1, data: update1 }]);
      fs.files.set(`${paths.logs}/${profileId}.instance-1.1000.crdtlog`, logData1);

      // Create log from second instance
      const doc2 = new Y.Doc();
      doc2.getText('content').insert(0, 'Instance 2');
      const update2 = Y.encodeStateAsUpdate(doc2);

      const logData2 = createLogFile([{ timestamp: 1001, sequence: 1, data: update2 }]);
      fs.files.set(`${paths.logs}/${profileId}.instance-2.1001.crdtlog`, logData2);

      // Load and verify vector clock tracks both instances
      const result = await manager.loadTask(sdId, taskId, paths);

      expect(result.vectorClock['instance-1']).toBeDefined();
      expect(result.vectorClock['instance-1']?.sequence).toBe(1);
      expect(result.vectorClock['instance-2']).toBeDefined();
      expect(result.vectorClock['instance-2']?.sequence).toBe(1);

      result.doc.destroy();
      doc1.destroy();
      doc2.destroy();
    });
  });
});
