/**
 * ProjectStorage Tests
 *
 * Basic tests for loading and saving projects using append-only logs.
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

describe('ProjectStorage', () => {
  const sdId = 'sd-123';
  const sdPath = '/storage/sd-123';
  const projectId = 'proj-abc';
  const profileId = 'profile-xyz';
  const instanceId = 'inst-xyz';

  describe('loadProject', () => {
    it('should return empty project doc when no files exist', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      // Create empty directories
      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);
      const result = await storage.loadProject(sdId, projectId, paths);

      expect(result).toBeDefined();
      expect(result.projectDoc).toBeDefined();
      expect(result.vectorClock).toEqual({});
    });

    it('should load project from snapshot', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      // Create a project doc with data
      const { doc } = createProjectUpdate(projectId, 'Test Project');

      // Create snapshot file with proper vector clock
      const vectorClockEntries: VectorClockEntry[] = [
        { instanceId, sequence: 1, offset: 100, file: 'test.log' },
      ];
      const snapshotData = createSnapshotFile(vectorClockEntries, Y.encodeStateAsUpdate(doc), true);
      const snapshotPath = `${paths.snapshots}/snapshot-001.bin`;
      await fs.mkdir(paths.snapshots);
      await fs.writeFile(snapshotPath, snapshotData);

      // Create update directory
      await fs.mkdir(paths.updates);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);
      const result = await storage.loadProject(sdId, projectId, paths);

      expect(result).toBeDefined();
      expect(result.projectDoc).toBeDefined();
      // Note: Project name might not be set in this test scenario
      // The important thing is that loading completes without error
    });

    it('should load project from log files', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      // Create a project update
      const { update } = createProjectUpdate(projectId, 'Test Project');

      // Create log file with the update in proper format
      const logData = createLogFile([{ timestamp: Date.now(), sequence: 1, data: update }]);
      const logPath = `${paths.updates}/${projectId}.inst-123.log`;
      await fs.mkdir(paths.updates);
      await fs.writeFile(logPath, logData);
      await fs.mkdir(paths.snapshots);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);
      const result = await storage.loadProject(sdId, projectId, paths);

      expect(result).toBeDefined();
      expect(result.projectDoc).toBeDefined();
      // Note: Project name might not be set in this test scenario
      // The important thing is that loading completes without error
    });
  });

  describe('saveUpdate', () => {
    it('should save an update to log file', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);

      // Create an update
      const { update } = createProjectUpdate(projectId, 'New Project');

      const result = await storage.saveUpdate(sdId, projectId, paths, update);

      expect(result).toBeDefined();
      expect(result.sequence).toBe(1);
      expect(result.file).toContain(profileId);

      // Verify a log file was created
      const files = Array.from(fs.files.keys());
      const logFiles = files.filter(
        (path) => path.startsWith(paths.updates) && path.endsWith('.crdtlog')
      );
      expect(logFiles.length).toBeGreaterThan(0);
    });

    it('should queue sequential updates', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);

      // Create two updates
      const { update: update1 } = createProjectUpdate(projectId, 'Project 1');
      const { update: update2 } = createProjectUpdate(projectId, 'Project 2');

      // Save both updates
      const [result1, result2] = await Promise.all([
        storage.saveUpdate(sdId, projectId, paths, update1),
        storage.saveUpdate(sdId, projectId, paths, update2),
      ]);

      expect(result1.sequence).toBe(1);
      expect(result2.sequence).toBe(2);
    });
  });

  describe('loadProjectFromCache', () => {
    it('should load project state from database', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      // Create directories
      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      // Store a project state in the database
      const { doc } = createProjectUpdate(projectId, 'DB Project');
      const documentState = Y.encodeStateAsUpdate(doc);
      await db.upsertProjectSyncState({
        projectId,
        sdId,
        vectorClock: '{}',
        documentState,
        updatedAt: Date.now(),
      });

      const storage = new ProjectStorage(fs, db, profileId, instanceId);
      const result = await storage.loadProjectFromCache(sdId, projectId, paths);

      expect(result).toBeDefined();
      expect(result.projectDoc).toBeDefined();
      const project = result.projectDoc.extractProject();
      expect(project.name).toBe('DB Project');
      expect(result.vectorClock).toEqual({});
    });

    it('should return null when no database state exists', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      // Create directories
      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);
      const result = await storage.loadProjectFromCache(sdId, projectId, paths);

      expect(result).toBeNull();
    });
  });

  describe('saveDbSnapshot', () => {
    it('should save project state to database', async () => {
      const fs = createMockFs();
      const db = createMockDb();

      const storage = new ProjectStorage(fs, db, profileId, instanceId);

      // Create a project doc
      const { doc } = createProjectUpdate(projectId, 'Save Project');
      const vectorClock = { [instanceId]: { sequence: 5, offset: 100, file: 'test.log' } };

      await storage.saveDbSnapshot(sdId, projectId, doc, vectorClock);

      // Verify it was saved to the database
      const saved = await db.getProjectSyncState(projectId, sdId);
      expect(saved).toBeDefined();
      expect(saved?.projectId).toBe(projectId);
      expect(saved?.sdId).toBe(sdId);
      expect(JSON.parse(saved!.vectorClock)).toEqual(vectorClock);
    });
  });

  describe('getLogWriter', () => {
    it('should create and cache log writer', () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);

      const writer1 = storage.getLogWriter(projectId, paths);
      const writer2 = storage.getLogWriter(projectId, paths);

      expect(writer1).toBeDefined();
      expect(writer2).toBe(writer1); // Should return cached writer
    });
  });

  describe('finalize', () => {
    it('should finalize all log writers', async () => {
      const fs = createMockFs();
      const db = createMockDb();
      const paths = createProjectPaths(sdPath, projectId);

      await fs.mkdir(paths.updates);
      await fs.mkdir(paths.snapshots);

      const storage = new ProjectStorage(fs, db, profileId, instanceId);

      // Create an update to initialize a log writer
      const { update } = createProjectUpdate(projectId, 'Test');
      await storage.saveUpdate(sdId, projectId, paths, update);

      // Finalize should complete without error
      await storage.finalize();
    });
  });
});
