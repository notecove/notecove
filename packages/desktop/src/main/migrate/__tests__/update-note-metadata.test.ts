/**
 * Note Metadata Update Tests
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import * as Y from 'yjs';
import { NoteDoc, writeLogHeader, writeLogRecord } from '@notecove/shared';
import { updateNoteMetadata, verifyNoteMetadataMigration } from '../update-note-metadata';
import { createIdMapping } from '../id-mapping';
import { MigrationLog } from '../log';
import { FolderTreeDoc } from '@notecove/shared';

/**
 * Helper to write a note CRDT log file
 */
async function writeNoteLog(logsPath: string, update: Uint8Array): Promise<void> {
  const timestamp = Date.now();
  const logFile = path.join(logsPath, `test-profile.test-instance.${timestamp}.crdtlog`);

  const header = writeLogHeader();
  const record = writeLogRecord(timestamp, 0, update);

  const logFileData = new Uint8Array(header.length + record.length);
  logFileData.set(header, 0);
  logFileData.set(record, header.length);

  await fs.writeFile(logFile, logFileData);
}

describe('Note Metadata Update', () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'migrate-note-meta-test-'));
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  describe('updateNoteMetadata', () => {
    it('should update note folderId to Base32', async () => {
      // Create a folder tree with Base64 folder ID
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
      await writeNoteLog(foldersPath, folderUpdate);

      // Create a note with Base64 ID and Base64 folderId
      const noteId = 'xyz789uvw456rst123opq'; // Base64 ID
      const notePath = path.join(testDir, 'notes', noteId);
      const noteLogsPath = path.join(notePath, 'logs');
      await fs.mkdir(noteLogsPath, { recursive: true });

      const noteDoc = new NoteDoc(noteId);
      noteDoc.initializeNote({
        id: noteId,
        created: Date.now(),
        modified: Date.now(),
        sdId: testDir,
        folderId: 'abc123def456ghi789jklm', // Base64 folder ID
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
      await writeNoteLog(noteLogsPath, noteUpdate);

      // Create ID mapping
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // Rename note directory to Base32 ID (simulating Phase 13.3)
      const newNoteId = idMap.notes[noteId]!.newId;
      const newNotePath = path.join(testDir, 'notes', newNoteId);
      await fs.rename(notePath, newNotePath);

      // Update note metadata
      const result = await updateNoteMetadata(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesUpdated).toBe(1);
      expect(result.totalNotes).toBe(1);

      // Verify the note was migrated
      const verification = await verifyNoteMetadataMigration(testDir, idMap, 'test-profile');
      expect(verification.valid).toBe(true);
      expect(verification.errors).toHaveLength(0);
    });

    it('should skip notes without folderId', async () => {
      // Create a note without folderId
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
        folderId: null, // No folder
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
      await writeNoteLog(noteLogsPath, noteUpdate);

      // Create ID mapping
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // Rename note directory to Base32 ID
      const newNoteId = idMap.notes[noteId]!.newId;
      const newNotePath = path.join(testDir, 'notes', newNoteId);
      await fs.rename(notePath, newNotePath);

      // Update note metadata
      const result = await updateNoteMetadata(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesUpdated).toBe(0); // No folder ID to update
    });

    it('should skip notes with already Base32 folderId', async () => {
      // Create a note with Base32 folderId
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
        folderId: '0123456789abcdefghjkmnpqrs', // Already Base32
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
      await writeNoteLog(noteLogsPath, noteUpdate);

      // Create ID mapping
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // Rename note directory to Base32 ID
      const newNoteId = idMap.notes[noteId]!.newId;
      const newNotePath = path.join(testDir, 'notes', newNoteId);
      await fs.rename(notePath, newNotePath);

      // Update note metadata
      const result = await updateNoteMetadata(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesUpdated).toBe(0); // Folder ID already Base32
    });

    it('should work with sharded note structure', async () => {
      // Create a folder tree with Base64 folder ID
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
      await writeNoteLog(foldersPath, folderUpdate);

      // Create a note in sharded structure with ID that starts with 'xy'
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
      await writeNoteLog(noteLogsPath, noteUpdate);

      // Create ID mapping
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // Rename note directory to Base32 ID
      const newNoteId = idMap.notes[noteId]!.newId;
      const newNotePath = path.join(
        testDir,
        'notes',
        newNoteId.charAt(0),
        newNoteId.charAt(1),
        newNoteId
      );
      await fs.mkdir(path.dirname(newNotePath), { recursive: true });
      await fs.rename(notePath, newNotePath);

      // Update note metadata
      const result = await updateNoteMetadata(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesUpdated).toBe(1);

      // Verify the note was migrated
      const verification = await verifyNoteMetadataMigration(testDir, idMap, 'test-profile');
      expect(verification.valid).toBe(true);
    });

    it('should not update in dry-run mode', async () => {
      // Create a folder and note with Base64 IDs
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
      await writeNoteLog(foldersPath, folderUpdate);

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
      await writeNoteLog(noteLogsPath, noteUpdate);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      const newNoteId = idMap.notes[noteId]!.newId;
      const newNotePath = path.join(testDir, 'notes', newNoteId);
      await fs.rename(notePath, newNotePath);

      // Dry-run mode
      const result = await updateNoteMetadata(testDir, idMap, log, {
        dryRun: true,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesUpdated).toBe(1);

      // Verify notes NOT actually updated (still Base64 folderId)
      const verification = await verifyNoteMetadataMigration(testDir, idMap, 'test-profile');
      expect(verification.valid).toBe(false); // Should fail because not actually migrated
    });

    it('should support resume by skipping completed updates', async () => {
      // Create a folder and note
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
      await writeNoteLog(foldersPath, folderUpdate);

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
      await writeNoteLog(noteLogsPath, noteUpdate);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      const newNoteId = idMap.notes[noteId]!.newId;
      const newNotePath = path.join(testDir, 'notes', newNoteId);
      await fs.rename(notePath, newNotePath);

      // First run
      const result1 = await updateNoteMetadata(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      expect(result1.success).toBe(true);
      expect(result1.notesUpdated).toBe(1);

      // Second run (should skip)
      const result2 = await updateNoteMetadata(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      expect(result2.success).toBe(true);
      expect(result2.notesUpdated).toBe(0); // Already completed
    });
  });

  describe('verifyNoteMetadataMigration', () => {
    it('should pass if notes migrated correctly', async () => {
      // Create a folder and note, then migrate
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
      await writeNoteLog(foldersPath, folderUpdate);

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
      await writeNoteLog(noteLogsPath, noteUpdate);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      const newNoteId = idMap.notes[noteId]!.newId;
      const newNotePath = path.join(testDir, 'notes', newNoteId);
      await fs.rename(notePath, newNotePath);

      await updateNoteMetadata(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      const verification = await verifyNoteMetadataMigration(testDir, idMap, 'test-profile');

      expect(verification.valid).toBe(true);
      expect(verification.errors).toHaveLength(0);
    });

    it('should fail if notes not migrated', async () => {
      // Create a folder and note but don't migrate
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
      await writeNoteLog(foldersPath, folderUpdate);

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
      await writeNoteLog(noteLogsPath, noteUpdate);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      const newNoteId = idMap.notes[noteId]!.newId;
      const newNotePath = path.join(testDir, 'notes', newNoteId);
      await fs.rename(notePath, newNotePath);

      // Don't actually migrate, just verify
      const verification = await verifyNoteMetadataMigration(testDir, idMap, 'test-profile');

      expect(verification.valid).toBe(false);
      expect(verification.errors.length).toBeGreaterThan(0);
    });
  });
});
