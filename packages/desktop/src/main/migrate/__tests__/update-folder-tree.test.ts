/**
 * Folder Tree Update Tests
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import * as Y from 'yjs';
import { FolderTreeDoc, writeLogHeader, writeLogRecord } from '@notecove/shared';
import { updateFolderTree, verifyFolderTreeMigration } from '../update-folder-tree';
import { createIdMapping } from '../id-mapping';
import { MigrationLog } from '../log';
import type { IdMigrationMap } from '../types';

/**
 * Helper to write a folder tree update to a log file
 */
async function writeFolderTreeLog(logsPath: string, update: Uint8Array): Promise<void> {
  const timestamp = Date.now();
  const logFile = path.join(logsPath, `test-profile.test-instance.${timestamp}.crdtlog`);

  const header = writeLogHeader();
  const record = writeLogRecord(timestamp, 0, update);

  const logFileData = new Uint8Array(header.length + record.length);
  logFileData.set(header, 0);
  logFileData.set(record, header.length);

  await fs.writeFile(logFile, logFileData);
}

describe('Folder Tree Update', () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'migrate-folder-test-'));
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  describe('updateFolderTree', () => {
    it('should update folder IDs to Base32', async () => {
      // Create folder tree with Base64 IDs
      const foldersPath = path.join(testDir, 'folders', 'logs');
      await fs.mkdir(foldersPath, { recursive: true });

      const folderTreeDoc = new FolderTreeDoc(testDir);

      // Add folders with Base64 IDs
      folderTreeDoc.createFolder({
        id: 'abc123def456ghi789jklm',
        name: 'Work',
        parentId: null,
        sdId: testDir,
        order: 0,
        deleted: false,
      });

      folderTreeDoc.createFolder({
        id: 'xyz789uvw456rst123opq',
        name: 'Projects',
        parentId: 'abc123def456ghi789jklm',
        sdId: testDir,
        order: 0,
        deleted: false,
      });

      // Save to disk
      const update = Y.encodeStateAsUpdate(folderTreeDoc.doc);

      await writeFolderTreeLog(foldersPath, update);

      // Create ID mapping
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // Update folder tree
      const result = await updateFolderTree(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      if (!result.success) {
        console.error('Update failed:', result.error);
      }

      expect(result.success).toBe(true);
      expect(result.foldersUpdated).toBe(2);
      expect(result.totalFolders).toBe(2);

      // Verify the folders were migrated
      const verification = await verifyFolderTreeMigration(testDir, idMap, 'test-profile');
      expect(verification.valid).toBe(true);
      expect(verification.errors).toHaveLength(0);
    });

    it('should preserve parent-child relationships', async () => {
      // Create folder tree with hierarchy
      const foldersPath = path.join(testDir, 'folders', 'logs');
      await fs.mkdir(foldersPath, { recursive: true });

      const folderTreeDoc = new FolderTreeDoc(testDir);

      // Root folder
      folderTreeDoc.createFolder({
        id: 'abc123def456ghi789jklm',
        name: 'Root',
        parentId: null,
        sdId: testDir,
        order: 0,
        deleted: false,
      });

      // Child folder
      folderTreeDoc.createFolder({
        id: 'xyz789uvw456rst123opq',
        name: 'Child',
        parentId: 'abc123def456ghi789jklm',
        sdId: testDir,
        order: 0,
        deleted: false,
      });

      // Grandchild folder
      folderTreeDoc.createFolder({
        id: 'mno345pqr678stu901vwx',
        name: 'Grandchild',
        parentId: 'xyz789uvw456rst123opq',
        sdId: testDir,
        order: 0,
        deleted: false,
      });

      // Save to disk
      const update = Y.encodeStateAsUpdate(folderTreeDoc.doc);

      await writeFolderTreeLog(foldersPath, update);

      // Create ID mapping and update
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      const result = await updateFolderTree(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      expect(result.success).toBe(true);

      // Verify parent-child relationships preserved
      const verification = await verifyFolderTreeMigration(testDir, idMap, 'test-profile');
      expect(verification.valid).toBe(true);
      expect(verification.errors).toHaveLength(0);
    });

    it('should skip folders already Base32', async () => {
      // Create folder tree with Base32 IDs
      const foldersPath = path.join(testDir, 'folders', 'logs');
      await fs.mkdir(foldersPath, { recursive: true });

      const folderTreeDoc = new FolderTreeDoc(testDir);

      folderTreeDoc.createFolder({
        id: '0123456789abcdefghjkmnpqrs',
        name: 'Work',
        parentId: null,
        sdId: testDir,
        order: 0,
        deleted: false,
      });

      const update = Y.encodeStateAsUpdate(folderTreeDoc.doc);

      await writeFolderTreeLog(foldersPath, update);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      const result = await updateFolderTree(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.foldersUpdated).toBe(0); // No folders needed updating
    });

    it('should not update in dry-run mode', async () => {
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

      const update = Y.encodeStateAsUpdate(folderTreeDoc.doc);

      await writeFolderTreeLog(foldersPath, update);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      const result = await updateFolderTree(testDir, idMap, log, {
        dryRun: true,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.foldersUpdated).toBe(1);

      // Verify folders NOT actually updated (still Base64)
      const verification = await verifyFolderTreeMigration(testDir, idMap, 'test-profile');
      expect(verification.valid).toBe(false); // Should fail because not actually migrated
    });

    it('should support resume by skipping completed updates', async () => {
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

      const update = Y.encodeStateAsUpdate(folderTreeDoc.doc);

      await writeFolderTreeLog(foldersPath, update);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // First run
      const result1 = await updateFolderTree(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      expect(result1.success).toBe(true);
      expect(result1.foldersUpdated).toBe(1);

      // Second run (should skip)
      const result2 = await updateFolderTree(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      expect(result2.success).toBe(true);
      expect(result2.foldersUpdated).toBe(0); // Already completed
    });
  });

  describe('verifyFolderTreeMigration', () => {
    it('should pass if all folders migrated correctly', async () => {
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

      const update = Y.encodeStateAsUpdate(folderTreeDoc.doc);

      await writeFolderTreeLog(foldersPath, update);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await updateFolderTree(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
        profileId: 'test-profile',
        instanceId: 'migration-instance',
      });

      await log.close();

      const verification = await verifyFolderTreeMigration(testDir, idMap, 'test-profile');

      expect(verification.valid).toBe(true);
      expect(verification.errors).toHaveLength(0);
    });

    it('should fail if folders not migrated', async () => {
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

      const update = Y.encodeStateAsUpdate(folderTreeDoc.doc);

      await writeFolderTreeLog(foldersPath, update);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      // Don't actually migrate
      const verification = await verifyFolderTreeMigration(testDir, idMap, 'test-profile');

      expect(verification.valid).toBe(false);
      expect(verification.errors.length).toBeGreaterThan(0);
    });
  });
});
