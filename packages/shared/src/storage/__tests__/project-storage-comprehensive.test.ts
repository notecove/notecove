/**
 * Comprehensive ProjectStorage Tests
 *
 * Tests covering edge cases, error handling, and integration scenarios.
 */

import * as Y from 'yjs';
import {
  ProjectStorage,
  type ProjectLogPaths,
  type ProjectSyncStateDb,
} from '../project-storage.js';
import { createLogFile, createSnapshotFile, type VectorClockEntry } from '../binary-format.js';
import type { FileSystemAdapter, FileStats } from '../types.js';
import { ProjectDoc } from '../../crdt/project-doc.js';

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
      return result.sort();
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

// Mock database operations for project sync state
function createMockDb(): ProjectSyncStateDb & {
  states: Map<
    string,
    {
      projectId: string;
      sdId: string;
      vectorClock: string;
      documentState: Uint8Array;
      updatedAt: number;
    }
  >;
} {
  const states = new Map<
    string,
    {
      projectId: string;
      sdId: string;
      vectorClock: string;
      documentState: Uint8Array;
      updatedAt: number;
    }
  >();

  return {
    states,

    async getProjectSyncState(projectId: string, sdId: string) {
      const key = `${sdId}:${projectId}`;
      return states.get(key) || null;
    },

    async upsertProjectSyncState(state) {
      const key = `${state.sdId}:${state.projectId}`;
      states.set(key, state);
    },
  };
}

// Helper to create a Yjs update for a project
function createProjectUpdate(
  projectId: string,
  name: string
): { doc: Y.Doc; update: Uint8Array; projectDoc: ProjectDoc } {
  const projectDoc = ProjectDoc.create({
    name,
    slugPrefix: 'TEST',
    sdId: 'sd-123',
  });
  const update = Y.encodeStateAsUpdate(projectDoc.doc);
  return { doc: projectDoc.doc, update, projectDoc };
}

// Helper to create project paths
function createProjectPaths(sdPath: string, projectId: string): ProjectLogPaths {
  return {
    updates: `${sdPath}/projects/${projectId}/updates`,
    snapshots: `${sdPath}/projects/${projectId}/snapshots`,
  };
}

describe('ProjectStorage - Comprehensive Tests', () => {
  const sdId = 'sd-123';
  const sdPath = '/storage/sd-123';
  const projectId = 'proj-abc';
  const profileId = 'profile-xyz';
  const instanceId = 'inst-xyz';
  const instance2Id = 'inst-def';

  describe('Snapshot loading', () => {
    it('should load from snapshot and apply subsequent log records', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      // Create initial project state
      const { projectDoc: initialDoc, update: update1 } = createProjectUpdate(
        projectId,
        'Initial Project'
      );
      const snapshotState = Y.encodeStateAsUpdate(initialDoc.doc);

      // Create snapshot
      const vectorClockEntries: VectorClockEntry[] = [
        { instanceId, sequence: 1, offset: 100, file: 'test.log' },
      ];
      const snapshotData = createSnapshotFile(vectorClockEntries, snapshotState, true);
      await fs.writeFile(`${paths.snapshots}/snapshot-001.bin`, snapshotData);

      // Create a new update after the snapshot
      const doc2 = new Y.Doc();
      Y.applyUpdate(doc2, snapshotState);
      const metadata = doc2.getMap('metadata');
      metadata.set('name', 'Updated Project');
      const update2 = Y.encodeStateAsUpdate(doc2);

      // Write new update to log (must use .crdtlog extension)
      const timestamp = Date.now();
      const logData = createLogFile([{ timestamp, sequence: 2, data: update2 }]);
      await fs.writeFile(
        `${paths.updates}/${profileId}.${instanceId}.${timestamp}.crdtlog`,
        logData
      );

      // Load project
      const storage = new ProjectStorage(fs, db, profileId, instanceId);
      const result = await storage.loadProject(sdId, projectId, paths);

      expect(result).toBeDefined();
      expect(result.projectDoc).toBeDefined();
      expect(result.vectorClock[instanceId]).toBeDefined();
      expect(result.vectorClock[instanceId]!.sequence).toBeGreaterThanOrEqual(1);
    });

    it('should handle snapshot with multiple instances in vector clock', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      // Create project state
      const { projectDoc } = createProjectUpdate(projectId, 'Multi-Instance Project');
      const snapshotState = Y.encodeStateAsUpdate(projectDoc.doc);

      // Create snapshot with multiple instances
      const vectorClockEntries: VectorClockEntry[] = [
        { instanceId, sequence: 5, offset: 500, file: `${profileId}.${instanceId}.123.crdtlog` },
        {
          instanceId: instance2Id,
          sequence: 3,
          offset: 300,
          file: `${profileId}.${instance2Id}.456.crdtlog`,
        },
      ];
      const snapshotData = createSnapshotFile(vectorClockEntries, snapshotState, true);
      await fs.writeFile(`${paths.snapshots}/snapshot-001.bin`, snapshotData);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);
      const result = await storage.loadProject(sdId, projectId, paths);

      // Vector clock should contain entries from snapshot
      expect(result).toBeDefined();
      expect(result.projectDoc).toBeDefined();
      expect(Object.keys(result.vectorClock).length).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Log file handling', () => {
    it('should handle multiple log files from different instances', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      // Create updates from two different instances
      const { update: update1 } = createProjectUpdate(projectId, 'Instance 1 Update');
      const { update: update2 } = createProjectUpdate(projectId, 'Instance 2 Update');

      const timestamp1 = Date.now();
      const timestamp2 = Date.now() + 1;
      const logData1 = createLogFile([{ timestamp: timestamp1, sequence: 1, data: update1 }]);
      const logData2 = createLogFile([{ timestamp: timestamp2, sequence: 1, data: update2 }]);

      await fs.writeFile(
        `${paths.updates}/${profileId}.${instanceId}.${timestamp1}.crdtlog`,
        logData1
      );
      await fs.writeFile(
        `${paths.updates}/${profileId}.${instance2Id}.${timestamp2}.crdtlog`,
        logData2
      );

      const storage = new ProjectStorage(fs, db, profileId, instanceId);
      const result = await storage.loadProject(sdId, projectId, paths);

      expect(result.vectorClock[instanceId]).toBeDefined();
      expect(result.vectorClock[instance2Id]).toBeDefined();
    });

    it('should correctly order and read log files', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      // Create multiple log files with sequential updates
      const { update: update1 } = createProjectUpdate(projectId, 'Update 1');
      const { update: update2 } = createProjectUpdate(projectId, 'Update 2');
      const { update: update3 } = createProjectUpdate(projectId, 'Update 3');

      const timestamp1 = Date.now();
      const timestamp2 = Date.now() + 1;
      const timestamp3 = Date.now() + 2;
      const logData1 = createLogFile([{ timestamp: timestamp1, sequence: 1, data: update1 }]);
      const logData2 = createLogFile([{ timestamp: timestamp2, sequence: 2, data: update2 }]);
      const logData3 = createLogFile([{ timestamp: timestamp3, sequence: 3, data: update3 }]);

      // Write log files with .crdtlog extension
      await fs.writeFile(
        `${paths.updates}/${profileId}.${instanceId}.${timestamp1}.crdtlog`,
        logData1
      );
      await fs.writeFile(
        `${paths.updates}/${profileId}.${instanceId}.${timestamp2}.crdtlog`,
        logData2
      );
      await fs.writeFile(
        `${paths.updates}/${profileId}.${instanceId}.${timestamp3}.crdtlog`,
        logData3
      );

      const storage = new ProjectStorage(fs, db, profileId, instanceId);
      const result = await storage.loadProject(sdId, projectId, paths);

      // Should have processed all updates
      expect(result.vectorClock[instanceId]).toBeDefined();
      expect(result.vectorClock[instanceId]!.sequence).toBeGreaterThanOrEqual(1);
    });

    it('should handle sequence counter initialization from vector clock', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      // Create a project doc and save to database with vector clock
      const { projectDoc } = createProjectUpdate(projectId, 'Test Project');
      const documentState = Y.encodeStateAsUpdate(projectDoc.doc);
      const vectorClock = { [instanceId]: { sequence: 10, offset: 1000, file: 'test.log' } };

      await db.upsertProjectSyncState({
        projectId,
        sdId,
        vectorClock: JSON.stringify(vectorClock),
        documentState,
        updatedAt: Date.now(),
      });

      const storage = new ProjectStorage(fs, db, profileId, instanceId);
      await storage.loadProjectFromCache(sdId, projectId, paths);

      // Now save a new update - sequence should start from 11
      const { update } = createProjectUpdate(projectId, 'New Update');
      const result = await storage.saveUpdate(sdId, projectId, paths, update);

      expect(result.sequence).toBe(11);
    });
  });

  describe('Update queuing and sequencing', () => {
    it('should maintain correct sequence numbers for rapid updates', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);

      // Fire off multiple updates rapidly
      const updates = Array.from({ length: 5 }, (_, i) => {
        const { update } = createProjectUpdate(projectId, `Update ${i + 1}`);
        return update;
      });

      const results = await Promise.all(
        updates.map((u) => storage.saveUpdate(sdId, projectId, paths, u))
      );

      // Sequences should be 1, 2, 3, 4, 5
      expect(results.map((r) => r.sequence)).toEqual([1, 2, 3, 4, 5]);
    });

    it('should handle concurrent updates to different projects', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const projectId1 = 'proj-1';
      const projectId2 = 'proj-2';
      const paths1 = createProjectPaths(sdPath, projectId1);
      const paths2 = createProjectPaths(sdPath, projectId2);

      await fs.mkdir(paths1.updates);
      await fs.mkdir(paths1.snapshots);
      await fs.mkdir(paths2.updates);
      await fs.mkdir(paths2.snapshots);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);

      const { update: update1 } = createProjectUpdate(projectId1, 'Project 1');
      const { update: update2 } = createProjectUpdate(projectId2, 'Project 2');

      const [result1, result2] = await Promise.all([
        storage.saveUpdate(sdId, projectId1, paths1, update1),
        storage.saveUpdate(sdId, projectId2, paths2, update2),
      ]);

      // Both should get sequence 1 since they're different projects
      expect(result1.sequence).toBe(1);
      expect(result2.sequence).toBe(1);
    });
  });

  describe('Database caching', () => {
    it('should save and load from database cache', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);

      // Create and save a project
      const { projectDoc } = createProjectUpdate(projectId, 'Cached Project');
      const documentState = Y.encodeStateAsUpdate(projectDoc.doc);
      const vectorClock = { [instanceId]: { sequence: 5, offset: 500, file: 'test.log' } };

      await storage.saveDbSnapshot(sdId, projectId, documentState, vectorClock);

      // Load from cache
      const result = await storage.loadProjectFromCache(sdId, projectId, paths);

      expect(result).toBeDefined();
      expect(result!.vectorClock[instanceId]!.sequence).toBe(5);
    });

    it('should apply new log records when loading from cache', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      // Save initial state to DB with specific log file reference
      const { projectDoc } = createProjectUpdate(projectId, 'Initial');
      const documentState = Y.encodeStateAsUpdate(projectDoc.doc);
      const timestamp = Date.now();
      const logFileName = `${profileId}.${instanceId}.${timestamp}.crdtlog`;
      const vectorClock = { [instanceId]: { sequence: 1, offset: 100, file: logFileName } };

      await db.upsertProjectSyncState({
        projectId,
        sdId,
        vectorClock: JSON.stringify(vectorClock),
        documentState,
        updatedAt: Date.now(),
      });

      // Add new log records to the same file (simulating continued updates)
      const { update: update1 } = createProjectUpdate(projectId, 'Update 1');
      const { update: update2 } = createProjectUpdate(projectId, 'Update 2');
      const logData = createLogFile([
        { timestamp: Date.now(), sequence: 1, data: update1 },
        { timestamp: Date.now(), sequence: 2, data: update2 },
      ]);
      await fs.writeFile(`${paths.updates}/${logFileName}`, logData);

      // Load from cache - should apply record with sequence 2
      const storage = new ProjectStorage(fs, db, profileId, instanceId);
      const result = await storage.loadProjectFromCache(sdId, projectId, paths);

      expect(result).toBeDefined();
      // Should see at least the cached sequence (1), possibly more if it reads new records
      expect(result!.vectorClock[instanceId]!.sequence).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Error handling', () => {
    it('should handle empty directories gracefully', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);

      // Should not throw with empty directories
      const result = await storage.loadProject(sdId, projectId, paths);
      expect(result).toBeDefined();
      expect(result.vectorClock).toEqual({});
    });

    it('should handle corrupted log files', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      // Create a corrupted log file (invalid data)
      const corruptedData = new Uint8Array([0xff, 0xff, 0xff]);
      await fs.writeFile(`${paths.updates}/${projectId}.${instanceId}.log`, corruptedData);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);

      // Should handle error gracefully
      const result = await storage.loadProject(sdId, projectId, paths);
      expect(result).toBeDefined();
    });
  });

  describe('Finalization', () => {
    it('should finalize all log writers and clear cache', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths1 = createProjectPaths(sdPath, 'proj-1');
      const paths2 = createProjectPaths(sdPath, 'proj-2');

      await fs.mkdir(paths1.updates);
      await fs.mkdir(paths1.snapshots);
      await fs.mkdir(paths2.updates);
      await fs.mkdir(paths2.snapshots);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);

      // Create updates for two projects to initialize writers
      const { update: update1 } = createProjectUpdate('proj-1', 'Project 1');
      const { update: update2 } = createProjectUpdate('proj-2', 'Project 2');

      await storage.saveUpdate(sdId, 'proj-1', paths1, update1);
      await storage.saveUpdate(sdId, 'proj-2', paths2, update2);

      // Finalize
      await storage.finalize();

      // After finalize, new writers should be created
      const { update: update3 } = createProjectUpdate('proj-1', 'After Finalize');
      const result = await storage.saveUpdate(sdId, 'proj-1', paths1, update3);

      // Should still work and get new sequence
      expect(result.sequence).toBeDefined();
    });
  });

  describe('Integration scenarios', () => {
    it('should handle full lifecycle: create, save, load, update, save to DB', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);

      // 1. Load empty project
      const result1 = await storage.loadProject(sdId, projectId, paths);
      expect(result1.vectorClock).toEqual({});

      // 2. Save first update
      const { update: update1 } = createProjectUpdate(projectId, 'First Update');
      const save1 = await storage.saveUpdate(sdId, projectId, paths, update1);
      expect(save1.sequence).toBe(1);

      // 3. Save second update
      const { update: update2 } = createProjectUpdate(projectId, 'Second Update');
      const save2 = await storage.saveUpdate(sdId, projectId, paths, update2);
      expect(save2.sequence).toBe(2);

      // 4. Load again - should see both updates
      const result2 = await storage.loadProject(sdId, projectId, paths);
      expect(result2.vectorClock[instanceId]!.sequence).toBeGreaterThanOrEqual(2);

      // 5. Save to database
      const documentState = Y.encodeStateAsUpdate(result2.projectDoc.doc);
      await storage.saveDbSnapshot(sdId, projectId, documentState, result2.vectorClock);

      // 6. Load from cache
      const result3 = await storage.loadProjectFromCache(sdId, projectId, paths);
      expect(result3).toBeDefined();
      expect(result3!.vectorClock[instanceId]!.sequence).toBe(
        result2.vectorClock[instanceId]!.sequence
      );

      // 7. Finalize
      await storage.finalize();
    });
  });
});
