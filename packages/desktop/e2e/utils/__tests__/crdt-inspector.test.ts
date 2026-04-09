/**
 * CRDTInspector Tests
 *
 * Tests for the CRDTInspector utility that provides high-level
 * CRDT file inspection and validation.
 */

import { mkdir, writeFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import * as Y from 'yjs';
import { CRDTInspector } from '../crdt-inspector';
import { buildCRDTLogFile } from '../crdt-log-parser';

describe('CRDTInspector', () => {
  let testDir: string;
  let inspector: CRDTInspector;

  beforeEach(async () => {
    testDir = join(tmpdir(), `crdt-inspector-test-${Date.now()}`);
    await mkdir(testDir, { recursive: true });
    inspector = new CRDTInspector(testDir);
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  describe('findNote', () => {
    it('should find note in sharded directory structure', async () => {
      // Create sharded structure: notes/5/x/5Xwulp123/ (lowercase shard dirs)
      const noteId = '5Xwulp123';
      const notePath = join(testDir, 'notes', '5', 'x', noteId);
      await mkdir(join(notePath, 'logs'), { recursive: true });

      const result = await inspector.findNote(noteId);

      expect(result).toBe(notePath);
    });

    it('should return null for non-existent note', async () => {
      const result = await inspector.findNote('nonexistent');

      expect(result).toBeNull();
    });

    it('should lowercase shard directories for case consistency', async () => {
      // Note ID starting with 'aB' should be in notes/a/b/ (lowercase)
      const noteId = 'aBcdefg123';
      const notePath = join(testDir, 'notes', 'a', 'b', noteId);
      await mkdir(join(notePath, 'logs'), { recursive: true });

      const result = await inspector.findNote(noteId);

      expect(result).toBe(notePath);
    });
  });

  describe('findTask', () => {
    it('should find task in sharded directory structure', async () => {
      const taskId = 'Xy123abc';
      const taskPath = join(testDir, 'tasks', 'x', 'y', taskId);
      await mkdir(join(taskPath, 'logs'), { recursive: true });

      const result = await inspector.findTask(taskId);

      expect(result).toBe(taskPath);
    });

    it('should return null for non-existent task', async () => {
      const result = await inspector.findTask('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('listNotes', () => {
    it('should list all notes in SD', async () => {
      // Create multiple notes (lowercase shard dirs)
      const noteIds = ['5Xabc', '5Xdef', 'aB123'];
      for (const noteId of noteIds) {
        const notePath = join(
          testDir,
          'notes',
          noteId[0].toLowerCase(),
          noteId[1].toLowerCase(),
          noteId
        );
        await mkdir(join(notePath, 'logs'), { recursive: true });
      }

      const result = await inspector.listNotes();

      expect(result.sort()).toEqual(noteIds.sort());
    });

    it('should return empty array when no notes exist', async () => {
      const result = await inspector.listNotes();

      expect(result).toEqual([]);
    });
  });

  describe('listTasks', () => {
    it('should list all tasks in SD', async () => {
      const taskIds = ['Ab123', 'Cd456'];
      for (const taskId of taskIds) {
        const taskPath = join(
          testDir,
          'tasks',
          taskId[0].toLowerCase(),
          taskId[1].toLowerCase(),
          taskId
        );
        await mkdir(join(taskPath, 'logs'), { recursive: true });
      }

      const result = await inspector.listTasks();

      expect(result.sort()).toEqual(taskIds.sort());
    });
  });

  describe('getLogFiles', () => {
    it('should return log files for a note', async () => {
      const noteId = '5Xtest';
      const logsPath = join(testDir, 'notes', '5', 'x', noteId, 'logs');
      await mkdir(logsPath, { recursive: true });

      await writeFile(join(logsPath, 'profile1.instance1.1707235200000.crdtlog'), 'data1');
      await writeFile(join(logsPath, 'profile1.instance1.1707235300000.crdtlog'), 'data2');

      const result = await inspector.getLogFiles(noteId, 'note');

      expect(result).toHaveLength(2);
      expect(result).toContain('profile1.instance1.1707235200000.crdtlog');
      expect(result).toContain('profile1.instance1.1707235300000.crdtlog');
    });

    it('should return empty array for note without logs', async () => {
      const noteId = '5Xempty';
      const notePath = join(testDir, 'notes', '5', 'x', noteId);
      await mkdir(notePath, { recursive: true });
      // No logs directory

      const result = await inspector.getLogFiles(noteId, 'note');

      expect(result).toEqual([]);
    });

    it('should return log files for a task', async () => {
      const taskId = 'Abtask';
      const logsPath = join(testDir, 'tasks', 'A', 'b', taskId, 'logs');
      await mkdir(logsPath, { recursive: true });

      await writeFile(join(logsPath, 'profile1.instance1.1707235200000.crdtlog'), 'data');

      const result = await inspector.getLogFiles(taskId, 'task');

      expect(result).toHaveLength(1);
    });
  });

  describe('validateItem', () => {
    it('should validate a note with valid CRDT logs', async () => {
      const noteId = '5Xvalid';
      const logsPath = join(testDir, 'notes', '5', 'x', noteId, 'logs');
      await mkdir(logsPath, { recursive: true });

      // Create valid CRDT log: NCLG header + version + one record
      const header = Buffer.from('NCLG');
      const version = Buffer.from([0x01]);
      // Record: length=11 (varint), timestamp=1000 (8 bytes BE), sequence=1 (varint), data='xx' (2 bytes)
      const length = Buffer.from([11]); // varint for 11
      const timestamp = Buffer.alloc(8);
      timestamp.writeBigUInt64BE(BigInt(1000));
      const sequence = Buffer.from([1]); // varint for 1
      const data = Buffer.from('xx');

      const logBuffer = Buffer.concat([header, version, length, timestamp, sequence, data]);
      await writeFile(join(logsPath, 'test.crdtlog'), logBuffer);

      const result = await inspector.validateItem(noteId, 'note');

      expect(result.valid).toBe(true);
      expect(result.logCount).toBe(1);
      expect(result.sequenceErrors).toEqual([]);
    });

    it('should report invalid for non-existent note', async () => {
      const result = await inspector.validateItem('nonexistent', 'note');

      expect(result.valid).toBe(false);
      expect(result.error).toContain('not found');
    });

    it('should report sequence errors', async () => {
      const noteId = '5Xbadseq';
      const logsPath = join(testDir, 'notes', '5', 'x', noteId, 'logs');
      await mkdir(logsPath, { recursive: true });

      // Create log with out-of-order sequences (3, 1 instead of 1, 3)
      const header = Buffer.from('NCLG');
      const version = Buffer.from([0x01]);

      // Record 1: sequence=3
      const length1 = Buffer.from([11]);
      const timestamp1 = Buffer.alloc(8);
      timestamp1.writeBigUInt64BE(BigInt(1000));
      const sequence1 = Buffer.from([3]); // sequence 3
      const data1 = Buffer.from('xx');

      // Record 2: sequence=1 (out of order!)
      const length2 = Buffer.from([11]);
      const timestamp2 = Buffer.alloc(8);
      timestamp2.writeBigUInt64BE(BigInt(2000));
      const sequence2 = Buffer.from([1]); // sequence 1 - out of order
      const data2 = Buffer.from('yy');

      const logBuffer = Buffer.concat([
        header,
        version,
        length1,
        timestamp1,
        sequence1,
        data1,
        length2,
        timestamp2,
        sequence2,
        data2,
      ]);
      await writeFile(join(logsPath, 'test.crdtlog'), logBuffer);

      const result = await inspector.validateItem(noteId, 'note');

      expect(result.valid).toBe(false);
      expect(result.sequenceErrors.length).toBeGreaterThan(0);
    });
  });

  describe('getItemPath', () => {
    it('should construct correct path for note', async () => {
      const noteId = '5Xtest123';
      const expected = join(testDir, 'notes', '5', 'x', noteId);

      const result = inspector.getItemPath(noteId, 'note');

      expect(result).toBe(expected);
    });

    it('should construct correct path for task', async () => {
      const taskId = 'AbTask456';
      const expected = join(testDir, 'tasks', 'a', 'b', taskId);

      const result = inspector.getItemPath(taskId, 'task');

      expect(result).toBe(expected);
    });
  });

  describe('loadDocument', () => {
    it('should return a Y.Doc with merged state from all CRDT logs', async () => {
      const noteId = '5Xload1';
      const logsPath = join(testDir, 'notes', '5', 'x', noteId, 'logs');
      await mkdir(logsPath, { recursive: true });

      // Create a Y.Doc, set metadata, get the update
      const sourceDoc = new Y.Doc();
      const metadata = sourceDoc.getMap('metadata');
      metadata.set('id', noteId);
      metadata.set('title', 'Test Note');
      const update = Y.encodeStateAsUpdate(sourceDoc);

      // Write as a valid CRDT log file
      const logBuffer = buildCRDTLogFile(update, Date.now(), 1);
      await writeFile(join(logsPath, 'profile1.instance1.1000.crdtlog'), logBuffer);

      const doc = await inspector.loadDocument(noteId, 'note');

      expect(doc).toBeInstanceOf(Y.Doc);
      expect(doc.getMap('metadata').get('title')).toBe('Test Note');
      expect(doc.getMap('metadata').get('id')).toBe(noteId);
    });

    it('should merge multiple log files into one document', async () => {
      const noteId = '5Xmerge';
      const logsPath = join(testDir, 'notes', '5', 'x', noteId, 'logs');
      await mkdir(logsPath, { recursive: true });

      // First log: set title
      const doc1 = new Y.Doc();
      doc1.getMap('metadata').set('title', 'Original');
      const update1 = Y.encodeStateAsUpdate(doc1);
      await writeFile(
        join(logsPath, 'profile1.instance1.1000.crdtlog'),
        buildCRDTLogFile(update1, 1000, 1)
      );

      // Second log: update title (applies on top of first)
      const doc2 = new Y.Doc();
      Y.applyUpdate(doc2, update1);
      doc2.getMap('metadata').set('title', 'Updated');
      const update2 = Y.encodeStateAsUpdate(doc2);
      await writeFile(
        join(logsPath, 'profile1.instance1.2000.crdtlog'),
        buildCRDTLogFile(update2, 2000, 2)
      );

      const result = await inspector.loadDocument(noteId, 'note');

      expect(result.getMap('metadata').get('title')).toBe('Updated');
    });

    it('should return null for non-existent item', async () => {
      const result = await inspector.loadDocument('nonexistent', 'note');

      expect(result).toBeNull();
    });

    it('should return a Y.Doc for item with empty logs directory', async () => {
      const noteId = '5Xempty';
      const logsPath = join(testDir, 'notes', '5', 'x', noteId, 'logs');
      await mkdir(logsPath, { recursive: true });

      const result = await inspector.loadDocument(noteId, 'note');

      expect(result).toBeInstanceOf(Y.Doc);
    });

    it('should work for tasks', async () => {
      const taskId = 'Abtask1';
      const logsPath = join(testDir, 'tasks', 'A', 'b', taskId, 'logs');
      await mkdir(logsPath, { recursive: true });

      const sourceDoc = new Y.Doc();
      sourceDoc.getMap('metadata').set('title', 'Test Task');
      sourceDoc.getMap('metadata').set('isTask', true);
      const update = Y.encodeStateAsUpdate(sourceDoc);
      await writeFile(
        join(logsPath, 'profile1.instance1.1000.crdtlog'),
        buildCRDTLogFile(update, 1000, 1)
      );

      const doc = await inspector.loadDocument(taskId, 'task');

      expect(doc).toBeInstanceOf(Y.Doc);
      expect(doc!.getMap('metadata').get('title')).toBe('Test Task');
      expect(doc!.getMap('metadata').get('isTask')).toBe(true);
    });
  });

  describe('getDocumentState', () => {
    it('should return JSON representation of all shared types', async () => {
      const noteId = '5Xstate';
      const logsPath = join(testDir, 'notes', '5', 'x', noteId, 'logs');
      await mkdir(logsPath, { recursive: true });

      const sourceDoc = new Y.Doc();
      const metadata = sourceDoc.getMap('metadata');
      metadata.set('id', noteId);
      metadata.set('title', 'State Test');
      metadata.set('deleted', false);

      const content = sourceDoc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      para.insert(0, [new Y.XmlText('Hello World')]);
      content.insert(0, [para]);

      const update = Y.encodeStateAsUpdate(sourceDoc);
      await writeFile(
        join(logsPath, 'profile1.instance1.1000.crdtlog'),
        buildCRDTLogFile(update, 1000, 1)
      );

      const state = await inspector.getDocumentState(noteId, 'note');

      expect(state).not.toBeNull();
      expect(state!.metadata).toBeDefined();
      expect((state!.metadata as Record<string, unknown>).title).toBe('State Test');
      expect((state!.metadata as Record<string, unknown>).id).toBe(noteId);
      expect(state!.content).toBeDefined();
      expect(typeof state!.content).toBe('string');
      expect(state!.content as string).toContain('Hello World');
    });

    it('should return null for non-existent item', async () => {
      const result = await inspector.getDocumentState('nonexistent', 'note');

      expect(result).toBeNull();
    });
  });
});
