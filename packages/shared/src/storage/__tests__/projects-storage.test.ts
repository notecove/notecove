/**
 * Tests for ProjectsStorage
 */

import * as Y from 'yjs';
import {
  ProjectsStorage,
  type VectorClock,
  type ProjectsSyncStateDb,
} from '../projects-storage.js';
import type { FileSystemAdapter } from '../types.js';

/** Helper: create a valid single-client Yjs update */
function createValidUpdate(): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap('test').set('key', 'value');
  return Y.encodeStateAsUpdate(doc);
}

describe('ProjectsStorage', () => {
  let fs: jest.Mocked<FileSystemAdapter>;
  let db: jest.Mocked<ProjectsSyncStateDb>;
  let storage: ProjectsStorage;
  const profileId = 'test-profile';
  const instanceId = 'test-instance';
  const sdId = 'test-sd';
  const paths = {
    logs: '/test/logs',
    snapshots: '/test/snapshots',
  };

  beforeEach(() => {
    jest.restoreAllMocks(); // Clear all Jest spies between tests

    fs = {
      readDir: jest.fn(),
      readFile: jest.fn(),
      writeFile: jest.fn(),
      appendFile: jest.fn(),
      exists: jest.fn(),
      mkdir: jest.fn(),
      listFiles: jest.fn(),
      joinPath: jest.fn((...parts) => parts.join('/')),
      dirname: jest.fn((path) => path.split('/').slice(0, -1).join('/')),
      basename: jest.fn((path) => path.split('/').pop() || ''),
    } as jest.Mocked<FileSystemAdapter>;

    db = {
      getProjectsSyncState: jest.fn(),
      upsertProjectsSyncState: jest.fn(),
    };

    storage = new ProjectsStorage(fs, db, profileId, instanceId);
  });

  describe('loadProjects', () => {
    it('should load from snapshots and logs', async () => {
      // Mock empty logs directory
      fs.listFiles.mockResolvedValue([]);
      fs.exists.mockResolvedValue(true);

      const result = await storage.loadProjects(sdId, paths);

      expect(result.doc).toBeInstanceOf(Y.Doc);
      expect(result.vectorClock).toEqual({});
    });

    it('should handle missing log directory gracefully', async () => {
      // LogReader.listLogFiles catches errors and returns empty array
      fs.listFiles.mockRejectedValue(new Error('ENOENT'));
      fs.exists.mockResolvedValue(false);

      const result = await storage.loadProjects(sdId, paths);

      // Should successfully return with empty vector clock
      expect(result.doc).toBeInstanceOf(Y.Doc);
      expect(result.vectorClock).toEqual({});
    });

    it('should load from snapshot and apply vector clock', async () => {
      // Create a document with data
      const snapshotDoc = new Y.Doc();
      snapshotDoc.getMap('projects').set('project1', 'data1');
      const documentState = Y.encodeStateAsUpdate(snapshotDoc);

      // Mock SnapshotReader.findBestSnapshot
      const SnapshotReader = require('../snapshot-reader').SnapshotReader;
      jest.spyOn(SnapshotReader, 'findBestSnapshot').mockResolvedValue({
        filename: 'test.snapshot',
        path: '/test/snapshots/test.snapshot',
        instanceId: 'instance-1',
        timestamp: 1000,
        size: 100,
      });

      // Mock SnapshotReader.readSnapshot
      jest.spyOn(SnapshotReader, 'readSnapshot').mockResolvedValue({
        version: 1,
        complete: true,
        vectorClock: [
          {
            instanceId: 'instance-1',
            sequence: 5,
            offset: 200,
            filename: 'test.crdtlog',
          },
          {
            instanceId: 'instance-2',
            sequence: 3,
            offset: 150,
            filename: 'test2.crdtlog',
          },
        ],
        documentState,
      });

      // Mock empty logs directory (no new records)
      fs.listFiles.mockResolvedValue([]);

      const result = await storage.loadProjects(sdId, paths);

      // Verify doc has snapshot data
      expect(result.doc).toBeInstanceOf(Y.Doc);
      expect(result.doc.getMap('projects').get('project1')).toBe('data1');

      // Verify vector clock was built from snapshot
      expect(result.vectorClock).toEqual({
        'instance-1': {
          sequence: 5,
          offset: 200,
          file: 'test.crdtlog',
        },
        'instance-2': {
          sequence: 3,
          offset: 150,
          file: 'test2.crdtlog',
        },
      });
    });

    it('should apply log records after snapshot', async () => {
      // Create a snapshot with initial data
      const snapshotDoc = new Y.Doc();
      snapshotDoc.getMap('projects').set('project1', 'initial');
      const documentState = Y.encodeStateAsUpdate(snapshotDoc);

      const SnapshotReader = require('../snapshot-reader').SnapshotReader;
      jest.spyOn(SnapshotReader, 'findBestSnapshot').mockResolvedValue({
        filename: 'test.snapshot',
        path: '/test/snapshots/test.snapshot',
        instanceId: 'instance-1',
        timestamp: 1000,
        size: 100,
      });

      jest.spyOn(SnapshotReader, 'readSnapshot').mockResolvedValue({
        version: 1,
        complete: true,
        vectorClock: [
          {
            instanceId: 'instance-1',
            sequence: 5,
            offset: 200,
            filename: 'test.crdtlog',
          },
        ],
        documentState,
      });

      // Mock log files with new records
      const LogReader = require('../log-reader').LogReader;
      jest.spyOn(LogReader, 'listLogFiles').mockResolvedValue([
        {
          filename: 'test.crdtlog',
          path: '/test/logs/test.crdtlog',
          profileId: 'profile1',
          instanceId: 'instance-1',
          timestamp: 1000,
          size: 500,
        },
      ]);

      // Create an update to apply
      const updateDoc = new Y.Doc();
      updateDoc.getMap('projects').set('project1', 'initial');
      Y.applyUpdate(updateDoc, documentState); // Apply snapshot state first
      updateDoc.getMap('projects').set('project2', 'new-project');
      const update = Y.encodeStateAsUpdate(updateDoc);

      // Mock reading records from log
      jest.spyOn(LogReader, 'readRecords').mockImplementation(async function* () {
        yield {
          timestamp: 2000,
          sequence: 6,
          data: update,
          offset: 200,
          bytesRead: 50,
        };
      });

      fs.stat = jest.fn().mockResolvedValue({ size: 500 });

      const result = await storage.loadProjects(sdId, paths);

      // Verify both snapshot and log data applied
      expect(result.doc.getMap('projects').get('project1')).toBe('initial');
      expect(result.doc.getMap('projects').get('project2')).toBe('new-project');

      // Verify vector clock updated with new sequence
      expect(result.vectorClock['instance-1']).toEqual({
        sequence: 6,
        offset: 250,
        file: 'test.crdtlog',
      });
    });
  });

  describe('loadProjectsFromCache', () => {
    it('should return null when no cache exists', async () => {
      db.getProjectsSyncState.mockResolvedValue(null);

      const result = await storage.loadProjectsFromCache(sdId, paths);

      expect(result).toBeNull();
      expect(db.getProjectsSyncState).toHaveBeenCalledWith(sdId);
    });

    it('should load from cache when available', async () => {
      const doc = new Y.Doc();
      doc.getMap('test').set('key', 'value');
      const documentState = Y.encodeStateAsUpdate(doc);
      const vectorClock: VectorClock = {
        [instanceId]: {
          sequence: 5,
          offset: 100,
          file: 'test.crdtlog',
        },
      };

      db.getProjectsSyncState.mockResolvedValue({
        sdId,
        vectorClock: JSON.stringify(vectorClock),
        documentState,
        updatedAt: Date.now(),
      });

      // Mock empty logs directory (no new records)
      fs.listFiles.mockResolvedValue([]);
      fs.exists.mockResolvedValue(true);

      const result = await storage.loadProjectsFromCache(sdId, paths);

      expect(result).not.toBeNull();
      expect(result!.doc).toBeInstanceOf(Y.Doc);
      expect(result!.doc.getMap('test').get('key')).toBe('value');
      expect(result!.vectorClock).toEqual(vectorClock);
    });
  });

  describe('saveUpdate', () => {
    it('should save update and return result', async () => {
      const update = createValidUpdate();

      // Mock LogWriter behavior
      fs.exists.mockResolvedValue(true);
      fs.writeFile.mockResolvedValue(undefined);
      fs.appendFile.mockResolvedValue(undefined);
      fs.readFile.mockResolvedValue(Buffer.from([]));
      fs.listFiles.mockResolvedValue([]);

      const result = await storage.saveUpdate(sdId, paths, update);

      expect(result.sequence).toBe(1);
      expect(result.offset).toBeGreaterThanOrEqual(0);
      expect(result.file).toBeTruthy();
      expect(fs.writeFile).toHaveBeenCalled();
    });

    it('should increment sequence for multiple updates', async () => {
      const update1 = createValidUpdate();
      const update2 = createValidUpdate();

      fs.exists.mockResolvedValue(true);
      fs.writeFile.mockResolvedValue(undefined);
      fs.appendFile.mockResolvedValue(undefined);
      fs.readFile.mockResolvedValue(Buffer.from([]));
      fs.listFiles.mockResolvedValue([]);

      const result1 = await storage.saveUpdate(sdId, paths, update1);
      const result2 = await storage.saveUpdate(sdId, paths, update2);

      expect(result1.sequence).toBe(1);
      expect(result2.sequence).toBe(2);
    });
  });

  describe('saveDbSnapshot', () => {
    it('should save document state to database', async () => {
      const doc = new Y.Doc();
      doc.getMap('test').set('key', 'value');

      const vectorClock: VectorClock = {
        [instanceId]: {
          sequence: 5,
          offset: 100,
          file: 'test.crdtlog',
        },
      };

      await storage.saveDbSnapshot(sdId, doc, vectorClock);

      expect(db.upsertProjectsSyncState).toHaveBeenCalledWith(
        expect.objectContaining({
          sdId,
          vectorClock: JSON.stringify(vectorClock),
          documentState: expect.any(Uint8Array),
        })
      );
    });
  });

  describe('getLogWriter', () => {
    it('should create and return a log writer', () => {
      const writer1 = storage.getLogWriter(sdId, paths);
      const writer2 = storage.getLogWriter(sdId, paths);

      // Should return the same instance
      expect(writer1).toBe(writer2);
    });

    it('should create separate writers for different SDs', () => {
      const writer1 = storage.getLogWriter('sd1', paths);
      const writer2 = storage.getLogWriter('sd2', paths);

      expect(writer1).not.toBe(writer2);
    });
  });

  describe('finalize', () => {
    it('should finalize all log writers', async () => {
      // Create a log writer
      fs.exists.mockResolvedValue(true);
      fs.writeFile.mockResolvedValue(undefined);
      fs.appendFile.mockResolvedValue(undefined);
      fs.readFile.mockResolvedValue(Buffer.from([]));
      fs.listFiles.mockResolvedValue([]);

      // Trigger writer creation
      await storage.saveUpdate(sdId, paths, createValidUpdate());

      // Finalize
      await storage.finalize();

      // Verify write was called (finalize writes sentinel)
      expect(fs.writeFile).toHaveBeenCalled();
    });

    it('should clear all writers after finalize', async () => {
      fs.exists.mockResolvedValue(true);
      fs.writeFile.mockResolvedValue(undefined);
      fs.appendFile.mockResolvedValue(undefined);
      fs.readFile.mockResolvedValue(Buffer.from([]));
      fs.listFiles.mockResolvedValue([]);

      await storage.saveUpdate(sdId, paths, createValidUpdate());
      const writer1 = storage.getLogWriter(sdId, paths);

      await storage.finalize();

      // After finalize, getting writer should create a new instance
      const writer2 = storage.getLogWriter(sdId, paths);
      expect(writer1).not.toBe(writer2);
    });
  });

  describe('log replay (applyLogRecords)', () => {
    it('should apply records from new log file (no existing entry)', async () => {
      const LogReader = require('../log-reader').LogReader;

      // Mock log files
      jest.spyOn(LogReader, 'listLogFiles').mockResolvedValue([
        {
          filename: 'test.crdtlog',
          path: '/test/logs/test.crdtlog',
          profileId: 'profile1',
          instanceId: 'new-instance',
          timestamp: 1000,
          size: 100,
        },
      ]);

      // Create an update
      const doc = new Y.Doc();
      doc.getMap('test').set('key', 'value');
      const update = Y.encodeStateAsUpdate(doc);

      jest.spyOn(LogReader, 'readRecords').mockImplementation(async function* () {
        yield {
          timestamp: 1000,
          sequence: 1,
          data: update,
          offset: 0,
          bytesRead: 50,
        };
      });

      fs.stat = jest.fn().mockResolvedValue({ size: 100 });
      fs.listFiles.mockResolvedValue(['test.crdtlog']);

      const result = await storage.loadProjects(sdId, paths);

      expect(result.doc.getMap('test').get('key')).toBe('value');
      expect(result.vectorClock['new-instance']).toEqual({
        sequence: 1,
        offset: 50,
        file: 'test.crdtlog',
      });
    });

    it('should resume from same log file at offset', async () => {
      const LogReader = require('../log-reader').LogReader;
      const SnapshotReader = require('../snapshot-reader').SnapshotReader;

      // Mock no snapshot
      jest.spyOn(SnapshotReader, 'findBestSnapshot').mockResolvedValue(null);

      // Start with a document that has data
      const initialDoc = new Y.Doc();
      initialDoc.getMap('test').set('key', 'initial-value');
      const initialState = Y.encodeStateAsUpdate(initialDoc);

      // Mock that we have a cached state with vector clock
      const existingVectorClock: VectorClock = {
        'instance-1': {
          sequence: 5,
          offset: 200,
          file: 'profile1.instance-1.1000.crdtlog',
        },
      };

      db.getProjectsSyncState.mockResolvedValue({
        sdId,
        vectorClock: JSON.stringify(existingVectorClock),
        documentState: initialState,
        updatedAt: Date.now(),
      });

      // Mock log files
      jest.spyOn(LogReader, 'listLogFiles').mockResolvedValue([
        {
          filename: 'profile1.instance-1.1000.crdtlog',
          path: '/test/logs/profile1.instance-1.1000.crdtlog',
          profileId: 'profile1',
          instanceId: 'instance-1',
          timestamp: 1000,
          size: 500,
        },
      ]);

      // Create an update to apply
      const updateDoc = new Y.Doc();
      Y.applyUpdate(updateDoc, initialState);
      updateDoc.getMap('test').set('key', 'new-value');
      const update = Y.encodeStateAsUpdate(updateDoc);

      // Only return records after the offset
      jest
        .spyOn(LogReader, 'readRecords')
        .mockImplementation(async function* (path, fs, startOffset) {
          if (startOffset !== undefined) {
            expect(startOffset).toBe(200); // Should resume from last offset
          }
          yield {
            timestamp: 2000,
            sequence: 6,
            data: update,
            offset: 200,
            bytesRead: 50,
          };
        });

      fs.stat = jest.fn().mockResolvedValue({ size: 500 });

      // Load from cache which should resume reading from offset
      const result = await storage.loadProjectsFromCache(sdId, paths);

      expect(result).not.toBeNull();
      expect(result!.vectorClock['instance-1']).toEqual({
        sequence: 6,
        offset: 250,
        file: 'profile1.instance-1.1000.crdtlog',
      });
    });

    it('should skip older log files', async () => {
      const LogReader = require('../log-reader').LogReader;

      // Use proper filename format: profile.instance.timestamp.crdtlog
      // Filenames are compared lexicographically, and with timestamps they sort naturally
      jest.spyOn(LogReader, 'listLogFiles').mockResolvedValue([
        {
          filename: 'profile1.instance-1.1000.crdtlog', // Older file
          path: '/test/logs/profile1.instance-1.1000.crdtlog',
          profileId: 'profile1',
          instanceId: 'instance-1',
          timestamp: 1000,
          size: 100,
        },
        {
          filename: 'profile1.instance-1.2000.crdtlog', // Newer file
          path: '/test/logs/profile1.instance-1.2000.crdtlog',
          profileId: 'profile1',
          instanceId: 'instance-1',
          timestamp: 2000,
          size: 100,
        },
      ]);

      // Simulate that we've already processed the newer file
      const SnapshotReader = require('../snapshot-reader').SnapshotReader;
      jest.spyOn(SnapshotReader, 'findBestSnapshot').mockResolvedValue({
        filename: 'test.snapshot',
        path: '/test/snapshots/test.snapshot',
        instanceId: 'instance-1',
        timestamp: 1500,
        size: 100,
      });

      const snapshotDoc = new Y.Doc();
      snapshotDoc.getMap('test').set('key', 'value');

      jest.spyOn(SnapshotReader, 'readSnapshot').mockResolvedValue({
        version: 1,
        complete: true,
        vectorClock: [
          {
            instanceId: 'instance-1',
            sequence: 10,
            offset: 500,
            filename: 'profile1.instance-1.2000.crdtlog', // Already processed newer file
          },
        ],
        documentState: Y.encodeStateAsUpdate(snapshotDoc),
      });

      // Mock so the (vector-clock-covered, no-new-records) read of the newer file
      // doesn't fall through to the real LogReader against this test's bare mock fs
      // (which has no file content registered for that path).
      const readRecordsSpy = jest
        .spyOn(LogReader, 'readRecords')
        .mockImplementation(async function* () {});
      fs.stat = jest.fn().mockResolvedValue({ size: 100 });

      await storage.loadProjects(sdId, paths);

      // Should not read older file because it's <= the file in vector clock
      const calls = readRecordsSpy.mock.calls;
      expect(calls.some((call) => call[0].includes('1000.crdtlog'))).toBe(false);
    });

    it('should skip records with old sequence numbers', async () => {
      const LogReader = require('../log-reader').LogReader;

      jest.spyOn(LogReader, 'listLogFiles').mockResolvedValue([
        {
          filename: 'test.crdtlog',
          path: '/test/logs/test.crdtlog',
          profileId: 'profile1',
          instanceId: 'instance-1',
          timestamp: 1000,
          size: 500,
        },
      ]);

      const doc1 = new Y.Doc();
      doc1.getMap('test').set('key1', 'value1');
      const update1 = Y.encodeStateAsUpdate(doc1);

      const doc2 = new Y.Doc();
      Y.applyUpdate(doc2, update1);
      doc2.getMap('test').set('key2', 'value2');
      const update2 = Y.encodeStateAsUpdate(doc2);

      // Return records including old ones that should be skipped
      jest.spyOn(LogReader, 'readRecords').mockImplementation(async function* () {
        yield { timestamp: 1000, sequence: 3, data: update1, offset: 0, bytesRead: 50 }; // Should skip
        yield { timestamp: 2000, sequence: 5, data: update1, offset: 50, bytesRead: 50 }; // Should skip
        yield { timestamp: 3000, sequence: 6, data: update2, offset: 100, bytesRead: 50 }; // Should apply
      });

      const SnapshotReader = require('../snapshot-reader').SnapshotReader;
      jest.spyOn(SnapshotReader, 'findBestSnapshot').mockResolvedValue({
        filename: 'test.snapshot',
        path: '/test/snapshots/test.snapshot',
        instanceId: 'instance-1',
        timestamp: 1500,
        size: 100,
      });

      jest.spyOn(SnapshotReader, 'readSnapshot').mockResolvedValue({
        version: 1,
        complete: true,
        vectorClock: [
          {
            instanceId: 'instance-1',
            sequence: 5, // Already processed up to sequence 5
            offset: 50,
            filename: 'test.crdtlog',
          },
        ],
        documentState: update1,
      });

      fs.stat = jest.fn().mockResolvedValue({ size: 500 });

      const result = await storage.loadProjects(sdId, paths);

      // Should only have applied sequence 6
      expect(result.vectorClock['instance-1']?.sequence).toBe(6);
      expect(result.vectorClock['instance-1']?.offset).toBe(150);
    });

    it('should handle truncated log file errors', async () => {
      const LogReader = require('../log-reader').LogReader;

      jest.spyOn(LogReader, 'listLogFiles').mockResolvedValue([
        {
          filename: 'test.crdtlog',
          path: '/test/logs/test.crdtlog',
          profileId: 'profile1',
          instanceId: 'instance-1',
          timestamp: 1000,
          size: 100,
        },
      ]);

      jest.spyOn(LogReader, 'readRecords').mockImplementation(async function* () {
        throw new Error('Truncated record at offset 50');
      });

      fs.stat = jest.fn().mockResolvedValue({ size: 100 });
      fs.listFiles.mockResolvedValue(['test.crdtlog']);

      // Per Storage Tenets, truncation should be handled gracefully (not thrown)
      const result = await storage.loadProjects(sdId, paths);
      expect(result.doc).toBeInstanceOf(Y.Doc);
    });

    it('should hard-fail (not swallow) non-truncated errors (gh#95)', async () => {
      const LogReader = require('../log-reader').LogReader;
      const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();

      jest.spyOn(LogReader, 'listLogFiles').mockResolvedValue([
        {
          filename: 'test.crdtlog',
          path: '/test/logs/test.crdtlog',
          profileId: 'profile1',
          instanceId: 'instance-1',
          timestamp: 1000,
          size: 100,
        },
      ]);

      jest.spyOn(LogReader, 'readRecords').mockImplementation(async function* () {
        throw new Error('Some other error');
      });

      fs.stat = jest.fn().mockResolvedValue({ size: 100 });
      fs.listFiles.mockResolvedValue(['test.crdtlog']);

      // A genuinely undecodable (non-truncated) record must propagate, not be
      // silently swallowed — swallowing it is exactly what let gh#95's corruption
      // masquerade as a clean read and silently revert the document.
      await expect(storage.loadProjects(sdId, paths)).rejects.toThrow('Some other error');
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('[ProjectsStorage] Undecodable log file'),
        expect.objectContaining({ error: expect.stringContaining('Some other error') })
      );

      consoleWarnSpy.mockRestore();
    });

    it('should update vector clock only when new records are applied', async () => {
      const LogReader = require('../log-reader').LogReader;

      jest.spyOn(LogReader, 'listLogFiles').mockResolvedValue([
        {
          filename: 'test.crdtlog',
          path: '/test/logs/test.crdtlog',
          profileId: 'profile1',
          instanceId: 'instance-1',
          timestamp: 1000,
          size: 100,
        },
      ]);

      // Return empty iterator (no records to apply)
      jest.spyOn(LogReader, 'readRecords').mockImplementation(async function* () {
        // No records
      });

      const SnapshotReader = require('../snapshot-reader').SnapshotReader;
      jest.spyOn(SnapshotReader, 'findBestSnapshot').mockResolvedValue({
        filename: 'test.snapshot',
        path: '/test/snapshots/test.snapshot',
        instanceId: 'instance-1',
        timestamp: 1500,
        size: 100,
      });

      const doc = new Y.Doc();
      jest.spyOn(SnapshotReader, 'readSnapshot').mockResolvedValue({
        version: 1,
        complete: true,
        vectorClock: [
          {
            instanceId: 'instance-1',
            sequence: 5,
            offset: 200,
            filename: 'test.crdtlog',
          },
        ],
        documentState: Y.encodeStateAsUpdate(doc),
      });

      fs.stat = jest.fn().mockResolvedValue({ size: 100 });

      const result = await storage.loadProjects(sdId, paths);

      // Vector clock should remain from snapshot (no new records applied)
      expect(result.vectorClock['instance-1']).toEqual({
        sequence: 5,
        offset: 200,
        file: 'test.crdtlog',
      });
    });
  });

  describe('sequence management', () => {
    it('should initialize sequence from vector clock when loading from cache', async () => {
      const vectorClock: VectorClock = {
        [instanceId]: {
          sequence: 10,
          offset: 500,
          file: 'test.crdtlog',
        },
      };

      const doc = new Y.Doc();
      const documentState = Y.encodeStateAsUpdate(doc);

      db.getProjectsSyncState.mockResolvedValue({
        sdId,
        vectorClock: JSON.stringify(vectorClock),
        documentState,
        updatedAt: Date.now(),
      });

      fs.listFiles.mockResolvedValue([]);
      fs.exists.mockResolvedValue(true);

      await storage.loadProjectsFromCache(sdId, paths);

      // Next update should use sequence 11
      fs.exists.mockResolvedValue(true);
      fs.writeFile.mockResolvedValue(undefined);
      fs.appendFile.mockResolvedValue(undefined);
      fs.readFile.mockResolvedValue(Buffer.from([]));
      fs.listFiles.mockResolvedValue([]);

      const result = await storage.saveUpdate(sdId, paths, createValidUpdate());

      expect(result.sequence).toBe(11);
    });

    it('should not override higher sequence from vector clock', async () => {
      // First, initialize with sequence 5
      const vectorClock1: VectorClock = {
        [instanceId]: {
          sequence: 5,
          offset: 100,
          file: 'test.crdtlog',
        },
      };

      const doc = new Y.Doc();
      const documentState = Y.encodeStateAsUpdate(doc);

      db.getProjectsSyncState.mockResolvedValue({
        sdId,
        vectorClock: JSON.stringify(vectorClock1),
        documentState,
        updatedAt: Date.now(),
      });

      fs.listFiles.mockResolvedValue([]);
      fs.exists.mockResolvedValue(true);

      await storage.loadProjectsFromCache(sdId, paths);

      // Save one update (sequence 6)
      fs.exists.mockResolvedValue(true);
      fs.writeFile.mockResolvedValue(undefined);
      fs.appendFile.mockResolvedValue(undefined);
      fs.readFile.mockResolvedValue(Buffer.from([]));
      fs.listFiles.mockResolvedValue([]);

      const result1 = await storage.saveUpdate(sdId, paths, createValidUpdate());
      expect(result1.sequence).toBe(6);

      // Now try to reinitialize with lower sequence (should be ignored)
      const vectorClock2: VectorClock = {
        [instanceId]: {
          sequence: 3,
          offset: 50,
          file: 'old.crdtlog',
        },
      };

      // Create a new storage instance to test reinitialization
      const storage2 = new ProjectsStorage(fs, db, profileId, instanceId);

      db.getProjectsSyncState.mockResolvedValue({
        sdId,
        vectorClock: JSON.stringify(vectorClock2),
        documentState,
        updatedAt: Date.now(),
      });

      fs.listFiles.mockResolvedValue([]);
      fs.exists.mockResolvedValue(true);

      await storage2.loadProjectsFromCache(sdId, paths);

      // Next update should continue from 4, not from 7
      const result2 = await storage2.saveUpdate(sdId, paths, createValidUpdate());
      expect(result2.sequence).toBe(4);
    });
  });
});
