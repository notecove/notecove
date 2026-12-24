/**
 * Media Hash Mapping Tests
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import * as Y from 'yjs';
import { NoteDoc, writeLogHeader, writeLogRecord } from '@notecove/shared';
import {
  buildMediaHashMapping,
  loadMediaHashMapping,
  verifyMediaHashMapping,
} from '../map-media-hash';
import { createIdMapping } from '../id-mapping';
import { renameNoteDirectories } from '../rename-notes';
import { MigrationLog } from '../log';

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

describe('Media Hash Mapping', () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'map-media-test-'));
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  describe('buildMediaHashMapping', () => {
    it('should map media files to notes', async () => {
      // Create note with media references
      const noteId = 'abc123def456ghi789jklm';
      const notePath = path.join(testDir, 'notes', noteId);
      const noteLogsPath = path.join(notePath, 'logs');
      await fs.mkdir(noteLogsPath, { recursive: true });

      // Create note with image references
      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote({
        id: noteId,
        created: Date.now(),
        modified: Date.now(),
        sdId: testDir,
        folderId: null,
        deleted: false,
        pinned: false,
        isTask: false,
        title: null, // Notes extract title from content
        projectId: null,
        stateId: null,
        priority: null,
        typeId: null,
        typeIds: [],
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
        folderListPosition: null,

        assigneeId: null,
      });

      // Add content with media references
      noteDoc.doc.transact(() => {
        const XmlText = Y.XmlText;
        const XmlElement = Y.XmlElement;

        const para1 = new XmlElement('paragraph');
        const text1 = new XmlText();
        text1.insert(0, 'Image: ![](hash1.png)');
        para1.insert(0, [text1]);

        const para2 = new XmlElement('paragraph');
        const text2 = new XmlText();
        text2.insert(0, 'Another: ![](hash2.jpg)');
        para2.insert(0, [text2]);

        noteDoc.content.insert(0, [para1, para2]);
      });

      const noteUpdate = Y.encodeStateAsUpdate(noteDoc.doc);
      await writeLog(noteLogsPath, noteUpdate);

      // Create media files
      const mediaPath = path.join(testDir, 'media');
      await fs.mkdir(mediaPath, { recursive: true });
      await fs.writeFile(path.join(mediaPath, 'hash1.png'), 'fake image data');
      await fs.writeFile(path.join(mediaPath, 'hash2.jpg'), 'fake image data');

      // Create ID mapping and rename
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      // Build media hash mapping
      const result = await buildMediaHashMapping(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.totalMediaFiles).toBe(2);
      expect(result.mediaFilesMapped).toBe(2);
      expect(result.orphanedMediaFiles).toBe(0);

      // Load and verify mapping
      const mapping = await loadMediaHashMapping(testDir);
      expect(mapping).toHaveLength(2);

      // Check ordinals are assigned correctly
      const hash1Entry = mapping.find((m) => m.hash === 'hash1');
      const hash2Entry = mapping.find((m) => m.hash === 'hash2');

      expect(hash1Entry).toBeDefined();
      expect(hash2Entry).toBeDefined();

      expect(hash1Entry!.ordinal).toBe(0);
      expect(hash2Entry!.ordinal).toBe(1);

      expect(hash1Entry!.noteId).toBe(idMap.notes[noteId]!.newId);
      expect(hash2Entry!.noteId).toBe(idMap.notes[noteId]!.newId);
    });

    it('should detect orphaned media files', async () => {
      // Create media files with no references
      const mediaPath = path.join(testDir, 'media');
      await fs.mkdir(mediaPath, { recursive: true });
      await fs.writeFile(path.join(mediaPath, 'orphan1.png'), 'fake image data');
      await fs.writeFile(path.join(mediaPath, 'orphan2.jpg'), 'fake image data');

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      const result = await buildMediaHashMapping(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.totalMediaFiles).toBe(2);
      expect(result.mediaFilesMapped).toBe(0);
      expect(result.orphanedMediaFiles).toBe(2);
    });

    it('should skip new format media directories', async () => {
      // Create media directory with new format subdirectories
      const mediaPath = path.join(testDir, 'media');
      await fs.mkdir(path.join(mediaPath, 'notes'), { recursive: true });
      await fs.mkdir(path.join(mediaPath, 'tasks'), { recursive: true });

      // Add some legacy files
      await fs.writeFile(path.join(mediaPath, 'hash1.png'), 'fake image data');

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      const result = await buildMediaHashMapping(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.totalMediaFiles).toBe(1); // Only count legacy files
    });

    it('should handle no media directory', async () => {
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      const result = await buildMediaHashMapping(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.totalMediaFiles).toBe(0);
      expect(result.mediaFilesMapped).toBe(0);
    });

    it('should deduplicate media references within a note', async () => {
      // Create note with duplicate media references
      const noteId = 'abc123def456ghi789jklm';
      const notePath = path.join(testDir, 'notes', noteId);
      const noteLogsPath = path.join(notePath, 'logs');
      await fs.mkdir(noteLogsPath, { recursive: true });

      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote({
        id: noteId,
        created: Date.now(),
        modified: Date.now(),
        sdId: testDir,
        folderId: null,
        deleted: false,
        pinned: false,
        isTask: false,
        title: null, // Notes extract title from content
        projectId: null,
        stateId: null,
        priority: null,
        typeId: null,
        typeIds: [],
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
        folderListPosition: null,

        assigneeId: null,
      });

      // Add content with duplicate references
      noteDoc.doc.transact(() => {
        const XmlText = Y.XmlText;
        const XmlElement = Y.XmlElement;

        const para1 = new XmlElement('paragraph');
        const text1 = new XmlText();
        text1.insert(0, 'Image: ![](hash1.png)');
        para1.insert(0, [text1]);

        const para2 = new XmlElement('paragraph');
        const text2 = new XmlText();
        text2.insert(0, 'Again: ![](hash1.png)');
        para2.insert(0, [text2]);

        const para3 = new XmlElement('paragraph');
        const text3 = new XmlText();
        text3.insert(0, 'Once more: ![](hash1.png)');
        para3.insert(0, [text3]);

        noteDoc.content.insert(0, [para1, para2, para3]);
      });

      const noteUpdate = Y.encodeStateAsUpdate(noteDoc.doc);
      await writeLog(noteLogsPath, noteUpdate);

      // Create media file
      const mediaPath = path.join(testDir, 'media');
      await fs.mkdir(mediaPath, { recursive: true });
      await fs.writeFile(path.join(mediaPath, 'hash1.png'), 'fake image data');

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      const result = await buildMediaHashMapping(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.mediaFilesMapped).toBe(1); // Only mapped once

      const mapping = await loadMediaHashMapping(testDir);
      expect(mapping).toHaveLength(1);
      expect(mapping[0]!.ordinal).toBe(0);
    });

    it('should support resume', async () => {
      // Create media file
      const mediaPath = path.join(testDir, 'media');
      await fs.mkdir(mediaPath, { recursive: true });
      await fs.writeFile(path.join(mediaPath, 'hash1.png'), 'fake image data');

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // First run
      const result1 = await buildMediaHashMapping(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
      });

      expect(result1.success).toBe(true);

      // Second run (should skip)
      const result2 = await buildMediaHashMapping(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
      });

      await log.close();

      expect(result2.success).toBe(true);
      expect(result2.totalMediaFiles).toBe(result1.totalMediaFiles);
    });
  });

  describe('verifyMediaHashMapping', () => {
    it('should pass for valid mapping', async () => {
      // Create valid mapping
      const mapping = [
        {
          hash: 'hash1',
          ext: 'png',
          noteId: 'note1',
          ordinal: 0,
          originalFilename: 'hash1.png',
        },
        {
          hash: 'hash2',
          ext: 'jpg',
          noteId: 'note1',
          ordinal: 1,
          originalFilename: 'hash2.jpg',
        },
      ];

      const mappingPath = path.join(testDir, '.media-migration-map.json');
      await fs.writeFile(mappingPath, JSON.stringify(mapping, null, 2), 'utf8');

      const verification = await verifyMediaHashMapping(testDir);

      expect(verification.valid).toBe(true);
      expect(verification.errors).toHaveLength(0);
    });

    it('should detect non-sequential ordinals', async () => {
      // Create mapping with non-sequential ordinals
      const mapping = [
        {
          hash: 'hash1',
          ext: 'png',
          noteId: 'note1',
          ordinal: 0,
          originalFilename: 'hash1.png',
        },
        {
          hash: 'hash2',
          ext: 'jpg',
          noteId: 'note1',
          ordinal: 2, // Should be 1
          originalFilename: 'hash2.jpg',
        },
      ];

      const mappingPath = path.join(testDir, '.media-migration-map.json');
      await fs.writeFile(mappingPath, JSON.stringify(mapping, null, 2), 'utf8');

      const verification = await verifyMediaHashMapping(testDir);

      expect(verification.valid).toBe(false);
      expect(verification.errors.length).toBeGreaterThan(0);
      expect(verification.errors[0]).toContain('Non-sequential ordinals');
    });
  });
});
