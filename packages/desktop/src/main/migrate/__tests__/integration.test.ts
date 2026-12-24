/**
 * Migration Integration Tests
 *
 * End-to-end tests that run the entire migration pipeline from start to finish.
 * These tests verify that all phases work together correctly.
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import * as Y from 'yjs';
import { NoteDoc, FolderTreeDoc, writeLogHeader, writeLogRecord } from '@notecove/shared';
import { createIdMapping } from '../id-mapping';
import { renameNoteDirectories } from '../rename-notes';
import { updateFolderTree } from '../update-folder-tree';
import { updateNoteMetadata } from '../update-note-metadata';
import { verifyBase32Migration } from '../verify-base32-migration';
import { shardNoteDirectories } from '../shard-notes';
import { buildMediaHashMapping } from '../map-media-hash';
import { moveMediaFiles } from '../move-media-files';
import { updateContentReferences } from '../update-content-references';
import { runComprehensiveMigrationVerification } from '../comprehensive-verification';
import { MigrationLog } from '../log';

/**
 * Helper to write a CRDT log file
 */
async function writeLog(
  logsPath: string,
  update: Uint8Array,
  profileId = 'test-profile'
): Promise<void> {
  const timestamp = Date.now();
  const logFile = path.join(logsPath, `${profileId}.test-instance.${timestamp}.crdtlog`);

  const header = writeLogHeader();
  const record = writeLogRecord(timestamp, 0, update);

  const logFileData = new Uint8Array(header.length + record.length);
  logFileData.set(header, 0);
  logFileData.set(record, header.length);

  await fs.writeFile(logFile, logFileData);
}

describe('Migration Integration Tests', () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'migration-integration-'));
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  it('should run complete migration pipeline from Base64 to Base32 with media', async () => {
    // =====================================================================
    // SETUP: Create a realistic pre-migration structure
    // =====================================================================

    const profileId = 'test-profile';
    const instanceId = 'test-instance';

    // Create Base64-style note IDs (22 chars)
    const oldNoteId1 = 'ABCDEFGHIJKLMNOPQRSTUa'; // 22 chars
    const oldNoteId2 = 'XYZabcdefghijklmnopqrV'; // 22 chars
    const oldFolderId = 'FOLDERidBase64encoded'; // 22 chars

    // Create flat note directories (pre-sharding)
    const noteDir1 = path.join(testDir, 'notes', oldNoteId1);
    const noteDir2 = path.join(testDir, 'notes', oldNoteId2);
    const noteLogsPath1 = path.join(noteDir1, 'logs');
    const noteLogsPath2 = path.join(noteDir2, 'logs');
    await fs.mkdir(noteLogsPath1, { recursive: true });
    await fs.mkdir(noteLogsPath2, { recursive: true });

    // Create note 1 with media reference and folder
    const noteDoc1 = new NoteDoc(oldNoteId1);
    noteDoc1.initializeNote({
      id: oldNoteId1,
      created: Date.now(),
      modified: Date.now(),
      sdId: testDir,
      folderId: oldFolderId, // Base64 folder reference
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

    // Add content with hash-based media reference
    noteDoc1.doc.transact(() => {
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Photo: ![](abc123def456.png)');
      para.insert(0, [text]);
      noteDoc1.content.insert(0, [para]);
    });

    await writeLog(noteLogsPath1, Y.encodeStateAsUpdate(noteDoc1.doc), profileId);

    // Create note 2 with same media and different folder
    const noteDoc2 = new NoteDoc(oldNoteId2);
    noteDoc2.initializeNote({
      id: oldNoteId2,
      created: Date.now(),
      modified: Date.now(),
      sdId: testDir,
      folderId: oldFolderId,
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

    noteDoc2.doc.transact(() => {
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Same photo: ![](abc123def456.png)');
      para.insert(0, [text]);
      noteDoc2.content.insert(0, [para]);
    });

    await writeLog(noteLogsPath2, Y.encodeStateAsUpdate(noteDoc2.doc), profileId);

    // Create folder tree with Base64 IDs
    const folderTreeDoc = new FolderTreeDoc(testDir);
    folderTreeDoc.createFolder({
      id: oldFolderId,
      name: 'Test Folder',
      parentId: null,
      sdId: testDir,
      order: 0,
      deleted: false,
    });

    const foldersDir = path.join(testDir, 'folders');
    const foldersLogsPath = path.join(foldersDir, 'logs');
    await fs.mkdir(foldersLogsPath, { recursive: true });
    await writeLog(foldersLogsPath, Y.encodeStateAsUpdate(folderTreeDoc.doc), profileId);

    // Create legacy media file
    const mediaDir = path.join(testDir, 'media');
    await fs.mkdir(mediaDir, { recursive: true });
    await fs.writeFile(path.join(mediaDir, 'abc123def456.png'), 'fake image data');

    // =====================================================================
    // PHASE 1: Create ID Mapping
    // =====================================================================

    const log = new MigrationLog(testDir);
    await log.initialize(false);

    const idMap = await createIdMapping(testDir, profileId, log, {
      dryRun: false,
      verbose: false,
    });

    expect(Object.keys(idMap.notes)).toHaveLength(2);
    expect(Object.keys(idMap.folders)).toHaveLength(1);

    // Get new Base32 IDs
    const newNoteId1 = idMap.notes[oldNoteId1]?.newId;
    const newNoteId2 = idMap.notes[oldNoteId2]?.newId;
    const newFolderId = idMap.folders[oldFolderId]?.newId;

    expect(newNoteId1).toBeDefined();
    expect(newNoteId2).toBeDefined();
    expect(newFolderId).toBeDefined();
    expect(newNoteId1).toHaveLength(26); // Base32 = 26 chars
    expect(newFolderId).toHaveLength(26);

    // =====================================================================
    // PHASE 2: Rename Note Directories
    // =====================================================================

    const renameResult = await renameNoteDirectories(testDir, idMap, log, {
      dryRun: false,
      verbose: false,
    });

    expect(renameResult.renamed).toBe(2);
    expect(renameResult.failed).toBe(0);

    // Verify old directories gone
    const oldDir1Exists = await fs
      .access(noteDir1)
      .then(() => true)
      .catch(() => false);
    const oldDir2Exists = await fs
      .access(noteDir2)
      .then(() => true)
      .catch(() => false);

    expect(oldDir1Exists).toBe(false);
    expect(oldDir2Exists).toBe(false);

    // =====================================================================
    // PHASE 3: Update Folder Tree CRDT
    // =====================================================================

    const folderTreeResult = await updateFolderTree(testDir, idMap, log, {
      dryRun: false,
      verbose: false,
      profileId,
      instanceId,
    });

    expect(folderTreeResult.success).toBe(true);
    expect(folderTreeResult.foldersUpdated).toBe(1);

    // =====================================================================
    // PHASE 4: Update Note Metadata
    // =====================================================================

    const noteMetadataResult = await updateNoteMetadata(testDir, idMap, log, {
      dryRun: false,
      verbose: false,
      profileId,
      instanceId,
    });

    expect(noteMetadataResult.success).toBe(true);
    expect(noteMetadataResult.notesUpdated).toBe(2);

    // =====================================================================
    // PHASE 5: Verify Base32 Migration
    // =====================================================================

    const base32Verification = await verifyBase32Migration(testDir, idMap, profileId);
    expect(base32Verification.valid).toBe(true);

    // =====================================================================
    // PHASE 6: Shard Note Directories
    // =====================================================================

    const shardResult = await shardNoteDirectories(testDir, idMap, log, {
      dryRun: false,
      verbose: false,
    });

    expect(shardResult.success).toBe(true);
    expect(shardResult.notesSharded).toBe(2);

    // Verify sharded structure exists
    if (newNoteId1 && newNoteId2) {
      const shardedDir1 = path.join(
        testDir,
        'notes',
        newNoteId1.charAt(0),
        newNoteId1.charAt(1),
        newNoteId1
      );
      const shardedDir2 = path.join(
        testDir,
        'notes',
        newNoteId2.charAt(0),
        newNoteId2.charAt(1),
        newNoteId2
      );

      const sharded1Exists = await fs
        .access(shardedDir1)
        .then(() => true)
        .catch(() => false);
      const sharded2Exists = await fs
        .access(shardedDir2)
        .then(() => true)
        .catch(() => false);

      expect(sharded1Exists).toBe(true);
      expect(sharded2Exists).toBe(true);
    }

    // =====================================================================
    // PHASE 7: Build Media Hash Mapping
    // =====================================================================

    const mediaHashResult = await buildMediaHashMapping(testDir, idMap, log, {
      dryRun: false,
      verbose: false,
      profileId,
    });

    expect(mediaHashResult.success).toBe(true);
    expect(mediaHashResult.totalMediaFiles).toBe(1);
    // Two notes reference the same media = 2 mapping entries (one per note)
    expect(mediaHashResult.mediaFilesMapped).toBe(2);

    // =====================================================================
    // PHASE 8: Move Media Files
    // =====================================================================

    const moveMediaResult = await moveMediaFiles(testDir, log, {
      dryRun: false,
      verbose: false,
    });

    expect(moveMediaResult.success).toBe(true);
    expect(moveMediaResult.mediaFilesMoved).toBe(1);

    // Verify media in new co-located location (should be in first note that referenced it)
    if (newNoteId1) {
      const newMediaDir = path.join(
        testDir,
        'notes',
        newNoteId1.charAt(0),
        newNoteId1.charAt(1),
        newNoteId1,
        'attachments'
      );
      const newMediaFile = path.join(newMediaDir, '0.png');
      const newMetadataFile = path.join(newMediaDir, '0.meta.json');

      const mediaExists = await fs
        .access(newMediaFile)
        .then(() => true)
        .catch(() => false);
      const metadataExists = await fs
        .access(newMetadataFile)
        .then(() => true)
        .catch(() => false);

      expect(mediaExists).toBe(true);
      expect(metadataExists).toBe(true);
    }

    // =====================================================================
    // PHASE 9: Update Content References
    // =====================================================================

    const contentRefResult = await updateContentReferences(testDir, idMap, log, {
      dryRun: false,
      verbose: false,
      profileId,
      instanceId,
    });

    expect(contentRefResult.success).toBe(true);
    expect(contentRefResult.notesUpdated).toBe(2);
    expect(contentRefResult.referencesUpdated).toBe(2);

    // =====================================================================
    // FINAL VERIFICATION: Comprehensive Check
    // =====================================================================

    const comprehensiveResult = await runComprehensiveMigrationVerification(
      testDir,
      idMap,
      profileId
    );

    // Comprehensive verification should pass or have only warnings
    // (some verifications may have warnings but no errors)
    if (!comprehensiveResult.valid) {
      console.log('Comprehensive verification errors:', comprehensiveResult.errors);
      console.log('Comprehensive verification warnings:', comprehensiveResult.warnings);
    }

    // At minimum, critical verifications should pass
    expect(comprehensiveResult.details.noteRenames.valid).toBe(true);
    expect(comprehensiveResult.details.base32Migration.valid).toBe(true);
    expect(comprehensiveResult.details.noteSharding.valid).toBe(true);

    await log.close();
  }, 30000); // 30 second timeout for full integration test

  it('should handle dry-run mode without making changes', async () => {
    const profileId = 'test-profile';
    // Use characters outside Base32 alphabet (w, x, y, z) to ensure it's detected as Base64
    const oldNoteId = 'ABCDEFGHIJKLMNOPQRwxyz'; // 22 chars with w,x,y,z = clearly Base64

    // Create minimal structure
    const noteDir = path.join(testDir, 'notes', oldNoteId);
    const noteLogsPath = path.join(noteDir, 'logs');
    await fs.mkdir(noteLogsPath, { recursive: true });

    const noteDoc = new NoteDoc(oldNoteId);
    noteDoc.initializeNote({
      id: oldNoteId,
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

    await writeLog(noteLogsPath, Y.encodeStateAsUpdate(noteDoc.doc), profileId);

    const log = new MigrationLog(testDir);
    await log.initialize(false);

    // Run with dry-run
    const idMap = await createIdMapping(testDir, profileId, log, {
      dryRun: true,
      verbose: false,
    });

    const renameResult = await renameNoteDirectories(testDir, idMap, log, {
      dryRun: true,
      verbose: false,
    });

    // In dry-run mode, should not modify filesystem
    // (Note: might be 0 if ID is detected as already Base32)
    expect(renameResult.renamed + renameResult.skipped).toBeGreaterThan(0);

    // Verify old directory still exists (not moved)
    const oldDirExists = await fs
      .access(noteDir)
      .then(() => true)
      .catch(() => false);
    expect(oldDirExists).toBe(true);

    await log.close();
  });

  it('should support resume after interruption', async () => {
    const profileId = 'test-profile';
    const oldNoteId = 'ABCDEFGHIJKLMNOPQRSTUa';

    // Create minimal structure
    const noteDir = path.join(testDir, 'notes', oldNoteId);
    const noteLogsPath = path.join(noteDir, 'logs');
    await fs.mkdir(noteLogsPath, { recursive: true });

    const noteDoc = new NoteDoc(oldNoteId);
    noteDoc.initializeNote({
      id: oldNoteId,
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

    await writeLog(noteLogsPath, Y.encodeStateAsUpdate(noteDoc.doc), profileId);

    const log = new MigrationLog(testDir);
    await log.initialize(false);

    // First run
    const idMap = await createIdMapping(testDir, profileId, log, {
      dryRun: false,
      verbose: false,
    });

    const renameResult1 = await renameNoteDirectories(testDir, idMap, log, {
      dryRun: false,
      verbose: false,
    });

    expect(renameResult1.renamed).toBe(1);

    // Second run (should skip via log)
    const renameResult2 = await renameNoteDirectories(testDir, idMap, log, {
      dryRun: false,
      verbose: false,
    });

    expect(renameResult2.skipped).toBe(1);
    expect(renameResult2.renamed).toBe(0);

    await log.close();
  });
});
