/**
 * Base32 Migration Verification Tests
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import * as Y from 'yjs';
import { NoteDoc, FolderTreeDoc, writeLogHeader, writeLogRecord } from '@notecove/shared';
import { verifyBase32Migration, generateMigrationReport } from '../verify-base32-migration';
import { createIdMapping } from '../id-mapping';
import { renameNoteDirectories } from '../rename-notes';
import { updateFolderTree } from '../update-folder-tree';
import { updateNoteMetadata } from '../update-note-metadata';
import { MigrationLog } from '../log';
import { generateBase32Id } from '@notecove/shared';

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

describe('Base32 Migration Verification', () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'verify-base32-test-'));
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  describe('verifyBase32Migration', () => {
    it('should pass when all IDs migrated correctly', async () => {
      // Create folder with Base64 ID
      const foldersPath = path.join(testDir, 'folders', 'logs');
      await fs.mkdir(foldersPath, { recursive: true });

      const folderTreeDoc = new FolderTreeDoc(testDir);
      folderTreeDoc.createFolder({
        id: 'abc123def456ghi789jklm',
        name: 'Work',
        parentId: null,
        sdId: testDir,
        order: 0,
        deleted: false,
      });

      const folderUpdate = Y.encodeStateAsUpdate(folderTreeDoc.doc);
      await writeLog(foldersPath, folderUpdate);

      // Create note with Base64 ID
      const noteId = 'xyz789uvw456rst123opq';
      const notePath = path.join(testDir, 'notes', noteId);
      const noteLogsPath = path.join(notePath, 'logs');
      await fs.mkdir(noteLogsPath, { recursive: true });

      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote({
        id: noteId,
        created: Date.now(),
        modified: Date.now(),
        sdId: testDir,
        folderId: 'abc123def456ghi789jklm',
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

      const noteUpdate = Y.encodeStateAsUpdate(noteDoc.doc);
      await writeLog(noteLogsPath, noteUpdate);

      // Create ID mapping and perform migration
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

      await updateFolderTree(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'test-instance',
      });

      await updateNoteMetadata(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'test-instance',
      });

      await log.close();

      // Verify
      const result = await verifyBase32Migration(testDir, idMap, 'test-profile');

      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.statistics.notesWithBase32Ids).toBe(1);
      expect(result.statistics.foldersWithBase32Ids).toBe(1);
    });

    it('should fail when notes not migrated', async () => {
      // Create note with Base64 ID but don't migrate
      const noteId = 'xyz789uvw456rst123opq';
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

      const noteUpdate = Y.encodeStateAsUpdate(noteDoc.doc);
      await writeLog(noteLogsPath, noteUpdate);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      // Don't migrate - just verify
      const result = await verifyBase32Migration(testDir, idMap, 'test-profile');

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should detect Base64 note directories', async () => {
      // Create note with Base64 ID
      const noteId = 'xyz789uvw456rst123opq';
      const notePath = path.join(testDir, 'notes', noteId);
      await fs.mkdir(notePath, { recursive: true });

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      // Verify (note directory still has Base64 ID)
      const result = await verifyBase32Migration(testDir, idMap, 'test-profile');

      expect(result.valid).toBe(false);
      const hasBase64Error = result.errors.some((e) => e.includes('non-Base32 ID'));
      expect(hasBase64Error).toBe(true);
    });

    it('should work with sharded note structure', async () => {
      // Create note in sharded structure with Base32 ID
      const noteId = generateBase32Id();
      const notePath = path.join(testDir, 'notes', noteId.charAt(0), noteId.charAt(1), noteId);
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

      const noteUpdate = Y.encodeStateAsUpdate(noteDoc.doc);
      await writeLog(noteLogsPath, noteUpdate);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      // Verify
      const result = await verifyBase32Migration(testDir, idMap, 'test-profile');

      expect(result.valid).toBe(true);
      expect(result.statistics.notesWithBase32Ids).toBe(1);
    });

    it('should provide detailed statistics', async () => {
      // Create multiple notes and folders
      const foldersPath = path.join(testDir, 'folders', 'logs');
      await fs.mkdir(foldersPath, { recursive: true });

      const folderTreeDoc = new FolderTreeDoc(testDir);
      folderTreeDoc.createFolder({
        id: 'abc123def456ghi789jklm',
        name: 'Folder1',
        parentId: null,
        sdId: testDir,
        order: 0,
        deleted: false,
      });
      folderTreeDoc.createFolder({
        id: 'def456ghi789jklm012nop',
        name: 'Folder2',
        parentId: null,
        sdId: testDir,
        order: 1,
        deleted: false,
      });

      const folderUpdate = Y.encodeStateAsUpdate(folderTreeDoc.doc);
      await writeLog(foldersPath, folderUpdate);

      // Create two notes
      for (let i = 0; i < 2; i++) {
        const noteId = `note${i}abc123def456ghi78`;
        const notePath = path.join(testDir, 'notes', noteId);
        const noteLogsPath = path.join(notePath, 'logs');
        await fs.mkdir(noteLogsPath, { recursive: true });

        const noteDoc = new NoteDoc(noteId);
        noteDoc.initializeNote({
          id: noteId,
          created: Date.now(),
          modified: Date.now(),
          sdId: testDir,
          folderId: 'abc123def456ghi789jklm',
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

        const noteUpdate = Y.encodeStateAsUpdate(noteDoc.doc);
        await writeLog(noteLogsPath, noteUpdate);
      }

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

      await updateFolderTree(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'test-instance',
      });

      await updateNoteMetadata(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'test-instance',
      });

      await log.close();

      const result = await verifyBase32Migration(testDir, idMap, 'test-profile');

      expect(result.statistics.totalNotes).toBe(2);
      expect(result.statistics.totalFolders).toBe(2);
      expect(result.statistics.notesWithBase32Ids).toBe(2);
      expect(result.statistics.foldersWithBase32Ids).toBe(2);
    });
  });

  describe('generateMigrationReport', () => {
    it('should generate readable report for successful migration', async () => {
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      const result = await verifyBase32Migration(testDir, idMap, 'test-profile');

      const report = generateMigrationReport(result, idMap);

      expect(report).toContain('Base32 ID Migration Verification Report');
      expect(report).toContain('Migration Status: PASSED');
      expect(report).toContain('Migration Statistics');
    });

    it('should include errors in report', async () => {
      // Create note with Base64 ID but don't migrate
      const noteId = 'xyz789uvw456rst123opq';
      const notePath = path.join(testDir, 'notes', noteId);
      await fs.mkdir(notePath, { recursive: true });

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      const result = await verifyBase32Migration(testDir, idMap, 'test-profile');

      const report = generateMigrationReport(result, idMap);

      expect(report).toContain('Migration Status: FAILED');
      expect(report).toContain('Errors:');
    });
  });
});
