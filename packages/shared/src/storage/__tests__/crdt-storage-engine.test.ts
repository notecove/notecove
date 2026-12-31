/**
 * CRDT Storage Engine Tests
 *
 * Tests the shared utility functions that all 6 storage managers delegate to.
 */

import * as Y from 'yjs';
import type { FileSystemAdapter, FileStats } from '../types.js';
import type { VectorClock, SaveUpdateResult } from '../storage-types.js';
import {
  applyLogRecords,
  createLogWriter,
  initializeSequence,
  loadFromDisk,
  loadFromCache,
  saveUpdateQueued,
  saveUpdateDirect,
  finalizeWriters,
} from '../crdt-storage-engine.js';
import { LogWriter } from '../log-writer.js';
import { createSnapshotFile } from '../binary-format.js';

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
          const relative = filePath.substring(path.length + 1);
          if (!relative.includes('/')) {
            result.push(relative);
          }
        }
      }
      return result.sort();
    },

    async stat(path: string): Promise<FileStats> {
      const data = files.get(path);
      if (!data) throw new Error(`ENOENT: ${path}`);
      return { size: data.length, modifiedTime: Date.now() };
    },

    joinPath(...parts: string[]): string {
      return parts.join('/');
    },

    basename(path: string): string {
      return path.split('/').pop() || '';
    },
  };
}

const profileId = 'test-profile';
const instanceId = 'test-instance';
const logsDir = '/sd/logs';
const snapshotsDir = '/sd/snapshots';

describe('CRDT Storage Engine', () => {
  describe('initializeSequence', () => {
    it('should set sequence from vector clock entry for our instance', () => {
      const sequences = new Map<string, number>();
      const vectorClock: VectorClock = {
        [instanceId]: { sequence: 5, offset: 100, file: 'test.crdtlog' },
      };

      initializeSequence(instanceId, 'sd1:note1', vectorClock, sequences);

      expect(sequences.get('sd1:note1')).toBe(5);
    });

    it('should not overwrite higher existing sequence', () => {
      const sequences = new Map<string, number>();
      sequences.set('sd1:note1', 10);
      const vectorClock: VectorClock = {
        [instanceId]: { sequence: 5, offset: 100, file: 'test.crdtlog' },
      };

      initializeSequence(instanceId, 'sd1:note1', vectorClock, sequences);

      expect(sequences.get('sd1:note1')).toBe(10);
    });

    it('should do nothing if our instance not in vector clock', () => {
      const sequences = new Map<string, number>();
      const vectorClock: VectorClock = {
        'other-instance': { sequence: 5, offset: 100, file: 'test.crdtlog' },
      };

      initializeSequence(instanceId, 'sd1:note1', vectorClock, sequences);

      expect(sequences.has('sd1:note1')).toBe(false);
    });
  });

  describe('saveUpdateDirect', () => {
    it('should write a record and increment sequence', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);
      fs.directories.add(snapshotsDir);

      const writer = new LogWriter(logsDir, profileId, instanceId, fs);
      const sequences = new Map<string, number>();

      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'hello');
      const update = Y.encodeStateAsUpdate(doc);

      const result = await saveUpdateDirect({
        seqKey: 'sd1',
        writer,
        update,
        sequences,
      });

      expect(result.sequence).toBe(1);
      expect(sequences.get('sd1')).toBe(1);

      // Second write increments
      const update2 = Y.encodeStateAsUpdate(doc);
      const result2 = await saveUpdateDirect({
        seqKey: 'sd1',
        writer,
        update: update2,
        sequences,
      });

      expect(result2.sequence).toBe(2);
      expect(sequences.get('sd1')).toBe(2);
    });
  });

  describe('saveUpdateQueued', () => {
    it('should serialize concurrent writes', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);

      const writer = new LogWriter(logsDir, profileId, instanceId, fs);
      const sequences = new Map<string, number>();
      const writeQueues = new Map<string, Promise<SaveUpdateResult>>();

      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'hello');
      const update = Y.encodeStateAsUpdate(doc);

      // Fire two writes concurrently
      const [r1, r2] = await Promise.all([
        saveUpdateQueued({
          queueKey: 'sd1:note1',
          seqKey: 'sd1:note1',
          writer,
          update,
          sequences,
          writeQueues,
        }),
        saveUpdateQueued({
          queueKey: 'sd1:note1',
          seqKey: 'sd1:note1',
          writer,
          update,
          sequences,
          writeQueues,
        }),
      ]);

      // Sequences should be 1 and 2 (serialized)
      expect(r1.sequence).toBe(1);
      expect(r2.sequence).toBe(2);
    });
  });

  describe('saveUpdateQueued - singleton manager pattern', () => {
    it('should serialize many concurrent writes to the same sdId', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);

      const writer = new LogWriter(logsDir, profileId, instanceId, fs);
      const sequences = new Map<string, number>();
      const writeQueues = new Map<string, Promise<SaveUpdateResult>>();

      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'hello');

      // Fire 5 concurrent writes to same queue key (simulating singleton manager pattern)
      const promises: Promise<SaveUpdateResult>[] = [];
      for (let i = 0; i < 5; i++) {
        const sv = Y.encodeStateVector(doc);
        doc.getText('content').insert(doc.getText('content').length, `${i}`);
        const update = Y.encodeStateAsUpdate(doc, sv);
        promises.push(
          saveUpdateQueued({
            queueKey: 'sd1',
            seqKey: 'sd1',
            writer,
            update,
            sequences,
            writeQueues,
          })
        );
      }

      const results = await Promise.all(promises);

      // All 5 should get unique, monotonically increasing sequences
      for (let i = 0; i < results.length; i++) {
        expect(results[i]!.sequence).toBe(i + 1);
      }
      expect(sequences.get('sd1')).toBe(5);
    });

    it('should allow parallel writes to different queue keys', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);

      const writer = new LogWriter(logsDir, profileId, instanceId, fs);
      const sequences = new Map<string, number>();
      const writeQueues = new Map<string, Promise<SaveUpdateResult>>();

      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'hello');
      const update = Y.encodeStateAsUpdate(doc);

      // Writes to different keys should not block each other
      const [r1, r2] = await Promise.all([
        saveUpdateQueued({
          queueKey: 'sd1',
          seqKey: 'sd1',
          writer,
          update,
          sequences,
          writeQueues,
        }),
        saveUpdateQueued({
          queueKey: 'sd2',
          seqKey: 'sd2',
          writer,
          update,
          sequences,
          writeQueues,
        }),
      ]);

      // Both should get sequence 1 (independent queues)
      expect(r1.sequence).toBe(1);
      expect(r2.sequence).toBe(1);
      expect(sequences.get('sd1')).toBe(1);
      expect(sequences.get('sd2')).toBe(1);
    });
  });

  describe('loadFromDisk + applyLogRecords round trip', () => {
    it('should write records and load them back', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);
      fs.directories.add(snapshotsDir);

      // Write some data
      const writer = new LogWriter(logsDir, profileId, instanceId, fs);
      const sequences = new Map<string, number>();

      const doc = new Y.Doc();
      const text = doc.getText('content');

      for (let i = 0; i < 3; i++) {
        const sv = Y.encodeStateVector(doc);
        text.insert(text.length, `line${i} `);
        const update = Y.encodeStateAsUpdate(doc, sv);
        await saveUpdateDirect({ seqKey: 'sd1', writer, update, sequences });
      }
      await writer.finalize();

      // Load from disk
      const result = await loadFromDisk({
        snapshotsDir,
        logsDir,
        fs,
        logTag: 'Test',
      });

      expect(result.doc.getText('content').toString()).toBe('line0 line1 line2 ');
      expect(result.vectorClock[instanceId]).toBeDefined();
      expect(result.vectorClock[instanceId]!.sequence).toBe(3);
    });
  });

  describe('loadFromDisk with compressed snapshot', () => {
    /** Prepend zstd magic bytes to simulate compression */
    function fakeCompress(data: Uint8Array): Uint8Array {
      const compressed = new Uint8Array(4 + data.length);
      compressed.set([0x28, 0xb5, 0x2f, 0xfd], 0);
      compressed.set(data, 4);
      return compressed;
    }

    /** Mock decompress: strips fake zstd header */
    const mockDecompress = async (data: Uint8Array): Promise<Uint8Array> => {
      if (
        data.length >= 4 &&
        data[0] === 0x28 &&
        data[1] === 0xb5 &&
        data[2] === 0x2f &&
        data[3] === 0xfd
      ) {
        return data.slice(4);
      }
      return data;
    };

    it('should load document from compressed snapshot', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);
      fs.directories.add(snapshotsDir);

      // Create a Y.Doc with content, encode as snapshot
      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'from snapshot');
      const docState = Y.encodeStateAsUpdate(doc);
      const snapshotData = createSnapshotFile([], docState, true);

      // Store as compressed .snapshot.zst
      fs.files.set(`${snapshotsDir}/prof.inst.1000.snapshot.zst`, fakeCompress(snapshotData));

      const result = await loadFromDisk({
        snapshotsDir,
        logsDir,
        fs,
        compressionOptions: { decompress: mockDecompress },
        logTag: 'Test',
      });

      expect(result.doc.getText('content').toString()).toBe('from snapshot');
    });
  });

  describe('loadFromCache', () => {
    it('should apply cached state and new log records', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);
      fs.directories.add(snapshotsDir);

      // Write initial records
      const writer = new LogWriter(logsDir, profileId, instanceId, fs);
      const sequences = new Map<string, number>();

      const doc = new Y.Doc();
      const text = doc.getText('content');
      const sv = Y.encodeStateVector(doc);
      text.insert(0, 'cached ');
      const update = Y.encodeStateAsUpdate(doc, sv);
      await saveUpdateDirect({ seqKey: 'sd1', writer, update, sequences });

      // Simulate cached state at this point
      const cachedState = Y.encodeStateAsUpdate(doc);
      const loadResult1 = await loadFromDisk({ snapshotsDir, logsDir, fs, logTag: 'Test' });
      const cachedVectorClock = JSON.stringify(loadResult1.vectorClock);

      // Write more records after cache
      const sv2 = Y.encodeStateVector(doc);
      text.insert(text.length, 'new');
      const update2 = Y.encodeStateAsUpdate(doc, sv2);
      await saveUpdateDirect({ seqKey: 'sd1', writer, update: update2, sequences });
      await writer.finalize();

      // Load from cache — should get both cached and new content
      const result = await loadFromCache({
        cachedDocumentState: cachedState,
        cachedVectorClockJson: cachedVectorClock,
        logsDir,
        fs,
        logTag: 'Test',
      });

      expect(result.doc.getText('content').toString()).toBe('cached new');
      expect(result.vectorClock[instanceId]!.sequence).toBe(2);
    });

    it('should fallback to empty vector clock when JSON is malformed', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);

      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'test');
      const cachedState = Y.encodeStateAsUpdate(doc);

      const result = await loadFromCache({
        cachedDocumentState: cachedState,
        cachedVectorClockJson: 'NOT VALID JSON{{{',
        logsDir,
        fs,
        logTag: 'Test',
      });

      // Should load the doc successfully with empty vector clock
      expect(result.doc.getText('content').toString()).toBe('test');
      expect(result.vectorClock).toEqual({});
    });
  });

  describe('createLogWriter', () => {
    it('should create a writer', () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);

      const writer = createLogWriter({
        logsDir,
        profileId,
        instanceId,
        fs,
        logTag: 'Test',
      });

      expect(writer).toBeInstanceOf(LogWriter);
    });
  });

  describe('finalizeWriters', () => {
    it('should finalize all writers and clear the map', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);

      const writers = new Map<string, LogWriter>();
      const w1 = new LogWriter(logsDir, profileId, instanceId, fs);
      const w2 = new LogWriter(logsDir, profileId, 'other-instance', fs);
      writers.set('key1', w1);
      writers.set('key2', w2);

      await finalizeWriters(writers);

      expect(writers.size).toBe(0);
    });
  });

  describe('applyLogRecords truncation handling', () => {
    it('should continue on truncated log file without throwing', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);
      fs.directories.add(snapshotsDir);

      // Write a record
      const writer = new LogWriter(logsDir, profileId, instanceId, fs);
      const sequences = new Map<string, number>();

      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'test');
      const update = Y.encodeStateAsUpdate(doc);
      await saveUpdateDirect({ seqKey: 'sd1', writer, update, sequences });
      await writer.finalize();

      // Truncate the log file
      const logFiles = await fs.listFiles(logsDir);
      expect(logFiles.length).toBe(1);
      const logPath = fs.joinPath(logsDir, logFiles[0]!);
      const fullData = await fs.readFile(logPath);
      const truncated = fullData.slice(0, Math.floor(fullData.length * 0.6));
      await fs.writeFile(logPath, truncated);

      // Should NOT throw — per Storage Tenets, truncation is expected
      const newDoc = new Y.Doc();
      const vectorClock: VectorClock = {};

      await expect(
        applyLogRecords({
          doc: newDoc,
          vectorClock,
          logsDir,
          fs,
          logTag: 'Test',
        })
      ).resolves.not.toThrow();
    });

    it('should apply records before truncation point and update vector clock', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);
      fs.directories.add(snapshotsDir);

      // Write multiple records
      const writer = new LogWriter(logsDir, profileId, instanceId, fs);
      const sequences = new Map<string, number>();

      const doc = new Y.Doc();
      const text = doc.getText('content');

      // Write 3 records
      for (let i = 0; i < 3; i++) {
        const sv = Y.encodeStateVector(doc);
        text.insert(text.length, `line${i} `);
        const update = Y.encodeStateAsUpdate(doc, sv);
        await saveUpdateDirect({ seqKey: 'sd1', writer, update, sequences });
      }
      await writer.finalize();

      // Get the full file and truncate to keep roughly the first 2 records
      const logFiles = await fs.listFiles(logsDir);
      const logPath = fs.joinPath(logsDir, logFiles[0]!);
      const fullData = await fs.readFile(logPath);
      // Truncate at ~75% to cut off the third record but keep first two
      const truncated = fullData.slice(0, Math.floor(fullData.length * 0.75));
      await fs.writeFile(logPath, truncated);

      // Load — should get the records before the truncation
      const newDoc = new Y.Doc();
      const vectorClock: VectorClock = {};

      await applyLogRecords({
        doc: newDoc,
        vectorClock,
        logsDir,
        fs,
        logTag: 'Test',
      });

      // Should have applied at least the first record (content is not empty)
      const content = newDoc.getText('content').toString();
      expect(content.length).toBeGreaterThan(0);
      expect(content).toContain('line0');

      // Vector clock should be updated for the records that were applied
      const entry = vectorClock[instanceId];
      expect(entry).toBeDefined();
      expect(entry!.sequence).toBeGreaterThan(0);
    });

    it('should continue to next file after truncated file', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);
      fs.directories.add(snapshotsDir);

      // Write records from two different instances
      const writer1 = new LogWriter(logsDir, profileId, 'instance-1', fs);
      const writer2 = new LogWriter(logsDir, profileId, 'instance-2', fs);
      const seq1 = new Map<string, number>();
      const seq2 = new Map<string, number>();

      // Instance 1 writes
      const doc1 = new Y.Doc();
      doc1.getText('content').insert(0, 'from-instance-1');
      const update1 = Y.encodeStateAsUpdate(doc1);
      await saveUpdateDirect({ seqKey: 'sd1', writer: writer1, update: update1, sequences: seq1 });
      await writer1.finalize();

      // Instance 2 writes
      const doc2 = new Y.Doc();
      doc2.getText('other').insert(0, 'from-instance-2');
      const update2 = Y.encodeStateAsUpdate(doc2);
      await saveUpdateDirect({ seqKey: 'sd1', writer: writer2, update: update2, sequences: seq2 });
      await writer2.finalize();

      // Truncate instance-1's log file
      const logFiles = await fs.listFiles(logsDir);
      const instance1File = logFiles.find((f) => f.includes('instance-1'));
      expect(instance1File).toBeDefined();
      const logPath = fs.joinPath(logsDir, instance1File!);
      const fullData = await fs.readFile(logPath);
      await fs.writeFile(logPath, fullData.slice(0, 10)); // severely truncate

      // Load — should still get instance-2's data
      const newDoc = new Y.Doc();
      const vectorClock: VectorClock = {};

      await applyLogRecords({
        doc: newDoc,
        vectorClock,
        logsDir,
        fs,
        logTag: 'Test',
      });

      // Instance-2's content should be loaded
      expect(newDoc.getText('other').toString()).toBe('from-instance-2');
      expect(vectorClock['instance-2']).toBeDefined();
    });

    it('should read every update after a crash left a torn tail and the writer restarted', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);
      fs.directories.add(snapshotsDir);

      const source = new Y.Doc();
      const text = source.getText('content');
      const updates: Uint8Array[] = [];
      source.on('update', (u: Uint8Array) => updates.push(u));

      // Writer 1: two good updates, then a crash mid-append
      const writer1 = new LogWriter(logsDir, profileId, 'instance-1', fs);
      const seq = new Map<string, number>();
      text.insert(0, 'a');
      text.insert(1, 'b');
      for (const u of updates) {
        await saveUpdateDirect({ seqKey: 'sd1', writer: writer1, update: u, sequences: seq });
      }
      const tornPath = writer1.getCurrentFile()!;
      const torn = new Uint8Array([0x40, 0x00, 0x00]); // claims 64 bytes, only 2 present
      await fs.appendFile(tornPath, torn);

      // Reader sees the first two updates and records its position
      const reader = new Y.Doc();
      const vectorClock: VectorClock = {};
      await applyLogRecords({ doc: reader, vectorClock, logsDir, fs, logTag: 'Test' });
      expect(reader.getText('content').toString()).toBe('ab');

      // Restart: new writer, same instance. Sequence continues from the clock.
      const writer2 = new LogWriter(logsDir, profileId, 'instance-1', fs);
      const seq2 = new Map<string, number>([['sd1', seq.get('sd1')!]]);
      updates.length = 0;
      text.insert(2, 'c');
      text.insert(3, 'd');
      for (const u of updates) {
        await saveUpdateDirect({ seqKey: 'sd1', writer: writer2, update: u, sequences: seq2 });
      }

      // Incremental replay from the stored vector clock picks up the new file
      await applyLogRecords({ doc: reader, vectorClock, logsDir, fs, logTag: 'Test' });
      expect(reader.getText('content').toString()).toBe('abcd');

      // A cold reader agrees
      const cold = new Y.Doc();
      await applyLogRecords({ doc: cold, vectorClock: {}, logsDir, fs, logTag: 'Test' });
      expect(cold.getText('content').toString()).toBe('abcd');
    });
  });

  describe('applyLogRecords - profile restore with same instance id (gh#12 regression)', () => {
    it('does not permanently skip a newer log file whose profile-id prefix sorts before the cached one', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);
      fs.directories.add(snapshotsDir);

      const sharedInstanceId = 'shared-instance';
      const source = new Y.Doc();
      const text = source.getText('content');
      const updates: Uint8Array[] = [];
      source.on('update', (u: Uint8Array) => updates.push(u));

      // Original profile writes the first log file. Its profile id prefix ("zzz-profile")
      // sorts lexically *after* the profile id the instance will use post-restore.
      const nowSpy = jest.spyOn(Date, 'now');
      nowSpy.mockReturnValue(1_000);
      const writer1 = new LogWriter(logsDir, 'zzz-profile', sharedInstanceId, fs);
      const seq = new Map<string, number>();
      text.insert(0, 'before-restore ');
      for (const u of updates) {
        await saveUpdateDirect({ seqKey: 'sd1', writer: writer1, update: u, sequences: seq });
      }
      await writer1.finalize();

      // A reader caches state up through this file (simulating the DB-cache vector clock).
      const cachedDoc = new Y.Doc();
      const vectorClock: VectorClock = {};
      await applyLogRecords({ doc: cachedDoc, vectorClock, logsDir, fs, logTag: 'Test' });
      expect(cachedDoc.getText('content').toString()).toBe('before-restore ');
      expect(vectorClock[sharedInstanceId]!.file).toContain('zzz-profile');

      // Profile restore/clone: same instance id, new profile id ("aaa-profile") that sorts
      // lexically *before* the old one, writing a genuinely newer log file.
      nowSpy.mockReturnValue(2_000);
      const writer2 = new LogWriter(logsDir, 'aaa-profile', sharedInstanceId, fs);
      const seq2 = new Map<string, number>([['sd1', seq.get('sd1')!]]);
      updates.length = 0;
      text.insert(text.length, 'after-restore');
      for (const u of updates) {
        await saveUpdateDirect({ seqKey: 'sd1', writer: writer2, update: u, sequences: seq2 });
      }
      await writer2.finalize();
      nowSpy.mockRestore();

      // Resuming from the cached vector clock must still pick up the new file: a naive
      // lexical filename comparison would wrongly conclude "aaa-profile..." sorts before
      // "zzz-profile..." and skip it forever, even though it is the newer file.
      await applyLogRecords({ doc: cachedDoc, vectorClock, logsDir, fs, logTag: 'Test' });
      expect(cachedDoc.getText('content').toString()).toBe('before-restore after-restore');
      expect(vectorClock[sharedInstanceId]!.file).toContain('aaa-profile');

      // A cold reader (no prior cache) agrees, confirming the content truly landed on disk.
      const cold = new Y.Doc();
      await applyLogRecords({ doc: cold, vectorClock: {}, logsDir, fs, logTag: 'Test' });
      expect(cold.getText('content').toString()).toBe('before-restore after-restore');
    });
  });

  describe('applyLogRecords corruption handling (gh#95)', () => {
    it('should hard-fail (not silently swallow) a record whose length framing is intact but whose payload is undecodable', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);
      fs.directories.add(snapshotsDir);

      const writer = new LogWriter(logsDir, profileId, instanceId, fs);
      const sequences = new Map<string, number>();

      const doc = new Y.Doc();
      // A long insert so the payload dominates the record and corrupting a chunk
      // of it can't be mistaken for corrupting the fixed-size timestamp/sequence header.
      doc.getText('content').insert(0, 'x'.repeat(500));
      const update = Y.encodeStateAsUpdate(doc);
      await saveUpdateDirect({ seqKey: 'sd1', writer, update, sequences });
      await writer.finalize();

      const logFiles = await fs.listFiles(logsDir);
      expect(logFiles.length).toBe(1);
      const logPath = fs.joinPath(logsDir, logFiles[0]!);
      const fullData = await fs.readFile(logPath);

      // Corrupt a chunk well inside the payload (past the fixed-size length/timestamp/
      // sequence prefix) WITHOUT changing the file's total length, so the record's
      // length-framing still looks complete — this must not be confused with truncation.
      const corrupted = new Uint8Array(fullData);
      const corruptStart = Math.floor(corrupted.length * 0.3);
      const corruptEnd = Math.floor(corrupted.length * 0.7);
      for (let i = corruptStart; i < corruptEnd; i++) {
        corrupted[i] = 0xff;
      }
      await fs.writeFile(logPath, corrupted);

      const newDoc = new Y.Doc();
      const vectorClock: VectorClock = {};

      // Per ADR/storage/format-design.md and the gh#95 incident, a genuinely corrupt
      // (non-truncated) record must surface as a failure, not be silently swallowed
      // and treated as if the file ended early. Swallowing it lets a caller like
      // reloadNote() believe a partial/regressed reconstruction is the full truth,
      // which silently reverts the document and corrupts the vector clock.
      await expect(
        applyLogRecords({
          doc: newDoc,
          vectorClock,
          logsDir,
          fs,
          logTag: 'Test',
        })
      ).rejects.toThrow();

      // And it must not have been swallowed into a "partial success" — no sequence
      // should have been recorded for a record that was never actually applied.
      expect(vectorClock[instanceId]).toBeUndefined();
    });
  });

  describe('multi-client incremental updates', () => {
    // These tests previously expected FullStateSnapshotError to be thrown for
    // any update with state from multiple Yjs clients. That guard rejected
    // legitimate multi-client INCREMENTAL updates produced when the editor's
    // baseline state vector did not cover every client present in the doc
    // (a common scenario when sync brings in updates from multiple peers
    // between load and the next auto-save). The guard caused iOS edits to
    // be silently dropped on the affected note. The fix removes the assertion
    // from the log-write hot path; the original concern (null baseline →
    // full-state snapshot) is enforced at the call site (e.g., the editor's
    // performAutoSave early-returns when originalStateVector is unset).

    it('saveUpdateDirect accepts a multi-client incremental update', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);

      const writer = new LogWriter(logsDir, profileId, instanceId, fs);
      const sequences = new Map<string, number>();

      // Build a multi-client update that mirrors the iOS-bug scenario:
      // baseline does not cover the foreign client, so the diff includes
      // that client's ops alongside the local client's edit.
      const doc1 = new Y.Doc();
      doc1.getText('content').insert(0, 'from-client-1');
      const local = new Y.Doc();
      const baselineSV = Y.encodeStateVector(local);
      Y.applyUpdate(local, Y.encodeStateAsUpdate(doc1));
      local.getText('content').insert(0, 'local-edit');
      const incremental = Y.encodeStateAsUpdate(local, baselineSV);

      const result = await saveUpdateDirect({
        seqKey: 'sd1',
        writer,
        update: incremental,
        sequences,
      });
      expect(result.sequence).toBe(1);
    });

    it('saveUpdateQueued accepts a multi-client incremental update', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);

      const writer = new LogWriter(logsDir, profileId, instanceId, fs);
      const sequences = new Map<string, number>();
      const writeQueues = new Map<string, Promise<SaveUpdateResult>>();

      const doc1 = new Y.Doc();
      doc1.getText('content').insert(0, 'from-client-1');
      const local = new Y.Doc();
      const baselineSV = Y.encodeStateVector(local);
      Y.applyUpdate(local, Y.encodeStateAsUpdate(doc1));
      local.getText('content').insert(0, 'local-edit');
      const incremental = Y.encodeStateAsUpdate(local, baselineSV);

      const result = await saveUpdateQueued({
        queueKey: 'sd1:note1',
        seqKey: 'sd1:note1',
        writer,
        update: incremental,
        sequences,
        writeQueues,
      });
      expect(result.sequence).toBe(1);
    });

    it('saveUpdateDirect accepts a single-client update', async () => {
      const fs = createMockFs();
      fs.directories.add(logsDir);

      const writer = new LogWriter(logsDir, profileId, instanceId, fs);
      const sequences = new Map<string, number>();

      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'hello');
      const update = Y.encodeStateAsUpdate(doc);

      const result = await saveUpdateDirect({ seqKey: 'sd1', writer, update, sequences });
      expect(result.sequence).toBe(1);
    });
  });
});
