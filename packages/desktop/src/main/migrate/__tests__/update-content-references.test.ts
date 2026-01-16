/**
 * Update Content References Tests
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import * as Y from 'yjs';
import { NoteDoc, writeLogHeader, writeLogRecord, LogReader } from '@notecove/shared';
import {
  updateContentReferences,
  verifyContentReferences,
} from '../update-content-references';
import { saveMediaHashMapping } from '../test-helpers';
import { MigrationLog } from '../log';
import { NodeFileSystemAdapter } from '../node-fs-adapter';
import type { IdMigrationMap, MediaHashMapping } from '../types';

/**
 * Helper to write a CRDT log file
 */
async function writeLog(logsPath: string, update: Uint8Array): Promise<void> {
  const timestamp = Date.now();
  const logFile = path.join(logsPath, `test-profile.test-instance.${timestamp}.crdtlog`);

  const header = writeLogHeader();
  const record = writeLogRecord(timestamp, 0, update);

  const logFileData = new Uint8Array(header.length + record.length);
  logFileData.set(header, 0);
  logFileData.set(record, header.length);

  await fs.writeFile(logFile, logFileData);
}

describe('Update Content References', () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'update-content-test-'));
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  describe('updateContentReferences', () => {
    it('should update hash-based media references to ordinal format', async () => {
      const noteId = 'abc123def456ghi789jklm01';

      // Create note directory structure
      const noteDir = path.join(testDir, 'notes', 'a', 'b', noteId);
      const logsPath = path.join(noteDir, 'logs');
      await fs.mkdir(logsPath, { recursive: true });

      // Create note with hash-based media references
      const noteDoc = new NoteDoc(noteId);
      noteDoc.doc.transact(() => {
        const para1 = new Y.XmlElement('paragraph');
        const text1 = new Y.XmlText();
        text1.insert(0, 'Image 1: ![](abc123def456.png)');
        para1.insert(0, [text1]);

        const para2 = new Y.XmlElement('paragraph');
        const text2 = new Y.XmlText();
        text2.insert(0, 'Image 2: ![alt text](def456abc123.jpg)');
        para2.insert(0, [text2]);

        noteDoc.content.insert(0, [para1, para2]);
      });

      // Write initial note CRDT
      const noteUpdate = Y.encodeStateAsUpdate(noteDoc.doc);
      await writeLog(logsPath, noteUpdate);

      // Create media hash mapping
      const mediaMapping: MediaHashMapping[] = [
        {
          hash: 'abc123def456',
          ext: 'png',
          noteId,
          ordinal: 0,
          originalFilename: 'photo1.png',
        },
        {
          hash: 'def456abc123',
          ext: 'jpg',
          noteId,
          ordinal: 1,
          originalFilename: 'photo2.jpg',
        },
      ];
      await saveMediaHashMapping(testDir, mediaMapping);

      // Create ID map
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {
          [noteId]: {
            oldId: noteId,
            newId: noteId,
            alreadyBase32: true,
          },
        },
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      // Update content references
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const result = await updateContentReferences(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'test-instance',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesUpdated).toBe(1);
      expect(result.referencesUpdated).toBe(2);
      expect(result.notesFailed).toBe(0);

      // Verify updated content by reloading the note
      const updatedNoteDoc = new NoteDoc(noteId);
      const fsAdapter = new NodeFileSystemAdapter();
      const logFiles = await LogReader.listLogFiles(logsPath, fsAdapter);

      for (const logFile of logFiles) {
        const records = await LogReader.readAllRecords(logFile.path, fsAdapter);
        for (const record of records) {
          Y.applyUpdate(updatedNoteDoc.doc, record.data, 'load');
        }
      }

      const updatedContent = updatedNoteDoc.getContentText();

      expect(updatedContent).toContain(`notes_${noteId}_0`);
      expect(updatedContent).toContain(`notes_${noteId}_1`);
      expect(updatedContent).not.toContain('abc123def456.png');
      expect(updatedContent).not.toContain('def456abc123.jpg');
    });

    it('should skip notes without media references', async () => {
      const noteId = 'abc123def456ghi789jklm01';

      // Create note directory structure
      const noteDir = path.join(testDir, 'notes', 'a', 'b', noteId);
      const logsPath = path.join(noteDir, 'logs');
      await fs.mkdir(logsPath, { recursive: true });

      // Create note without media references
      const noteDoc = new NoteDoc(noteId);
      noteDoc.doc.transact(() => {
        const para = new Y.XmlElement('paragraph');
        const text = new Y.XmlText();
        text.insert(0, 'Just text, no images');
        para.insert(0, [text]);
        noteDoc.content.insert(0, [para]);
      });

      // Write initial note CRDT
      const noteUpdate = Y.encodeStateAsUpdate(noteDoc.doc);
      await writeLog(logsPath, noteUpdate);

      // Create empty media mapping
      await saveMediaHashMapping(testDir, []);

      // Create ID map
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {
          [noteId]: {
            oldId: noteId,
            newId: noteId,
            alreadyBase32: true,
          },
        },
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      // Update content references
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const result = await updateContentReferences(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'test-instance',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesUpdated).toBe(0);
      expect(result.referencesUpdated).toBe(0);
    });

    it('should handle multiple notes with different media', async () => {
      const noteId1 = 'abc123def456ghi789jklm01';
      const noteId2 = 'def456ghi789jklm01nop234';

      // Create first note
      const noteDir1 = path.join(testDir, 'notes', 'a', 'b', noteId1);
      const logsPath1 = path.join(noteDir1, 'logs');
      await fs.mkdir(logsPath1, { recursive: true });

      const noteDoc1 = new NoteDoc(noteId1);
      noteDoc1.doc.transact(() => {
        const para = new Y.XmlElement('paragraph');
        const text = new Y.XmlText();
        text.insert(0, 'Image: ![](abc123def456.png)');
        para.insert(0, [text]);
        noteDoc1.content.insert(0, [para]);
      });

      const noteUpdate1 = Y.encodeStateAsUpdate(noteDoc1.doc);
      await writeLog(logsPath1, noteUpdate1);

      // Create second note
      const noteDir2 = path.join(testDir, 'notes', 'd', 'e', noteId2);
      const logsPath2 = path.join(noteDir2, 'logs');
      await fs.mkdir(logsPath2, { recursive: true });

      const noteDoc2 = new NoteDoc(noteId2);
      noteDoc2.doc.transact(() => {
        const para = new Y.XmlElement('paragraph');
        const text = new Y.XmlText();
        text.insert(0, 'Image: ![](def456abc123.jpg)');
        para.insert(0, [text]);
        noteDoc2.content.insert(0, [para]);
      });

      const noteUpdate2 = Y.encodeStateAsUpdate(noteDoc2.doc);
      await writeLog(logsPath2, noteUpdate2);

      // Create media hash mapping
      const mediaMapping: MediaHashMapping[] = [
        {
          hash: 'abc123def456',
          ext: 'png',
          noteId: noteId1,
          ordinal: 0,
        },
        {
          hash: 'def456abc123',
          ext: 'jpg',
          noteId: noteId2,
          ordinal: 0,
        },
      ];
      await saveMediaHashMapping(testDir, mediaMapping);

      // Create ID map
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {
          [noteId1]: {
            oldId: noteId1,
            newId: noteId1,
            alreadyBase32: true,
          },
          [noteId2]: {
            oldId: noteId2,
            newId: noteId2,
            alreadyBase32: true,
          },
        },
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      // Update content references
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const result = await updateContentReferences(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'test-instance',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesUpdated).toBe(2);
      expect(result.referencesUpdated).toBe(2);
    });

    it('should not update references in dry-run mode', async () => {
      const noteId = 'abc123def456ghi789jklm01';

      // Create note with hash-based reference
      const noteDir = path.join(testDir, 'notes', 'a', 'b', noteId);
      const logsPath = path.join(noteDir, 'logs');
      await fs.mkdir(logsPath, { recursive: true });

      const noteDoc = new NoteDoc(noteId);
      noteDoc.doc.transact(() => {
        const para = new Y.XmlElement('paragraph');
        const text = new Y.XmlText();
        text.insert(0, 'Image: ![](abc123def456.png)');
        para.insert(0, [text]);
        noteDoc.content.insert(0, [para]);
      });

      const initialUpdate = Y.encodeStateAsUpdate(noteDoc.doc);
      await writeLog(logsPath, initialUpdate);

      // Create media hash mapping
      const mediaMapping: MediaHashMapping[] = [
        {
          hash: 'abc123def456',
          ext: 'png',
          noteId,
          ordinal: 0,
        },
      ];
      await saveMediaHashMapping(testDir, mediaMapping);

      // Create ID map
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {
          [noteId]: {
            oldId: noteId,
            newId: noteId,
            alreadyBase32: true,
          },
        },
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      // Get initial log file count
      const initialLogFiles = await fs.readdir(logsPath);
      const initialLogCount = initialLogFiles.length;

      // Update content references in dry-run mode
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const result = await updateContentReferences(testDir, idMap, log, {
        dryRun: true,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'test-instance',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesUpdated).toBe(1);
      expect(result.referencesUpdated).toBe(1);

      // Verify no new log files created
      const finalLogFiles = await fs.readdir(logsPath);
      expect(finalLogFiles.length).toBe(initialLogCount);

      // Verify content unchanged
      const unchangedNoteDoc = new NoteDoc(noteId);
      Y.applyUpdate(unchangedNoteDoc.doc, initialUpdate, 'load');
      const unchangedContent = unchangedNoteDoc.getContentText();
      expect(unchangedContent).toContain('abc123def456.png');
    });

    it('should support resume', async () => {
      const noteId = 'abc123def456ghi789jklm01';

      // Create note
      const noteDir = path.join(testDir, 'notes', 'a', 'b', noteId);
      const logsPath = path.join(noteDir, 'logs');
      await fs.mkdir(logsPath, { recursive: true });

      const noteDoc = new NoteDoc(noteId);
      noteDoc.doc.transact(() => {
        const para = new Y.XmlElement('paragraph');
        const text = new Y.XmlText();
        text.insert(0, 'Image: ![](abc123def456.png)');
        para.insert(0, [text]);
        noteDoc.content.insert(0, [para]);
      });

      const noteUpdate = Y.encodeStateAsUpdate(noteDoc.doc);
      await writeLog(logsPath, noteUpdate);

      // Create media mapping
      const mediaMapping: MediaHashMapping[] = [
        {
          hash: 'abc123def456',
          ext: 'png',
          noteId,
          ordinal: 0,
        },
      ];
      await saveMediaHashMapping(testDir, mediaMapping);

      // Create ID map
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {
          [noteId]: {
            oldId: noteId,
            newId: noteId,
            alreadyBase32: true,
          },
        },
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      // First run
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const result1 = await updateContentReferences(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'test-instance',
      });

      expect(result1.success).toBe(true);
      expect(result1.notesUpdated).toBe(1);

      // Second run (should skip via log)
      const result2 = await updateContentReferences(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'test-instance',
      });

      await log.close();

      expect(result2.success).toBe(true);
      expect(result2.notesUpdated).toBe(0);
    });

    it('should handle no media mapping', async () => {
      const noteId = 'abc123def456ghi789jklm01';

      // Create ID map without any notes
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {
          [noteId]: {
            oldId: noteId,
            newId: noteId,
            alreadyBase32: true,
          },
        },
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      // No mapping file created
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const result = await updateContentReferences(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'test-instance',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesUpdated).toBe(0);
    });
  });

  describe('verifyContentReferences', () => {
    it('should pass when all references updated', async () => {
      const noteId = 'abc123def456ghi789jklm01';

      // Create note with ordinal-based references
      const noteDir = path.join(testDir, 'notes', 'a', 'b', noteId);
      const logsPath = path.join(noteDir, 'logs');
      await fs.mkdir(logsPath, { recursive: true });

      const noteDoc = new NoteDoc(noteId);
      noteDoc.doc.transact(() => {
        const para = new Y.XmlElement('paragraph');
        const text = new Y.XmlText();
        text.insert(0, `Image: ![](notes_${noteId}_0)`);
        para.insert(0, [text]);
        noteDoc.content.insert(0, [para]);
      });

      const noteUpdate = Y.encodeStateAsUpdate(noteDoc.doc);
      await writeLog(logsPath, noteUpdate);

      // Create media mapping (hash that should be replaced)
      const mediaMapping: MediaHashMapping[] = [
        {
          hash: 'abc123def456',
          ext: 'png',
          noteId,
          ordinal: 0,
        },
      ];
      await saveMediaHashMapping(testDir, mediaMapping);

      // Create ID map
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {
          [noteId]: {
            oldId: noteId,
            newId: noteId,
            alreadyBase32: true,
          },
        },
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      const verification = await verifyContentReferences(testDir, idMap);

      expect(verification.valid).toBe(true);
      expect(verification.errors).toHaveLength(0);
    });

    it('should detect remaining hash references', async () => {
      const noteId = 'abc123def456ghi789jklm01';

      // Create note with hash-based reference (not updated)
      const noteDir = path.join(testDir, 'notes', 'a', 'b', noteId);
      const logsPath = path.join(noteDir, 'logs');
      await fs.mkdir(logsPath, { recursive: true });

      const noteDoc = new NoteDoc(noteId);
      noteDoc.doc.transact(() => {
        const para = new Y.XmlElement('paragraph');
        const text = new Y.XmlText();
        text.insert(0, 'Image: ![](abc123def456.png)');
        para.insert(0, [text]);
        noteDoc.content.insert(0, [para]);
      });

      const noteUpdate = Y.encodeStateAsUpdate(noteDoc.doc);
      await writeLog(logsPath, noteUpdate);

      // Create media mapping
      const mediaMapping: MediaHashMapping[] = [
        {
          hash: 'abc123def456',
          ext: 'png',
          noteId,
          ordinal: 0,
        },
      ];
      await saveMediaHashMapping(testDir, mediaMapping);

      // Create ID map
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {
          [noteId]: {
            oldId: noteId,
            newId: noteId,
            alreadyBase32: true,
          },
        },
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      const verification = await verifyContentReferences(testDir, idMap);

      expect(verification.valid).toBe(false);
      expect(verification.errors.length).toBeGreaterThan(0);
      expect(verification.errors[0]).toContain('hash-based media reference');
    });
  });
});
