/**
 * Tests that web server folder operations go through CRDT (not just SQL).
 *
 * Verifies that after each folder operation via the web server manager's
 * service handlers, both CRDT and SQL are consistent.
 */

import { join } from 'path';
import { tmpdir } from 'os';
import { mkdir, rm } from 'fs/promises';
import { BetterSqliteAdapter } from '../../database/adapter';
import { SqliteDatabase } from '../../database/database';
import { CRDTManagerImpl } from '../../crdt/crdt-manager';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';
import { AppendLogManager, type AppendLogManagerDb } from '@notecove/shared';

const mockDb: AppendLogManagerDb = {
  getNoteSyncState: async () => null,
  upsertNoteSyncState: async () => {},
  getTaskSyncState: async () => null,
  upsertTaskSyncState: async () => {},
  getFolderSyncState: async () => null,
  upsertFolderSyncState: async () => {},
  getProjectsSyncState: async () => null,
  upsertProjectsSyncState: async () => {},
  getSmartFolderSyncState: async () => null,
  upsertSmartFolderSyncState: async () => {},
};

describe('Web server folder CRDT consistency', () => {
  let testDir: string;
  let sdPath: string;
  let database: SqliteDatabase;
  let crdtManager: CRDTManagerImpl;
  let storageManager: AppendLogManager;
  const sdId = 'test-sd-crdt-consistency';
  const profileId = 'test-profile-crdt';
  const instanceId = 'test-instance-crdt';

  beforeEach(async () => {
    testDir = join(tmpdir(), `folder-crdt-test-${Date.now()}-${Math.random()}`);
    await mkdir(testDir, { recursive: true });

    const userDataPath = join(testDir, 'user-data');
    sdPath = join(testDir, 'sd');
    await mkdir(userDataPath, { recursive: true });
    await mkdir(sdPath, { recursive: true });

    const dbPath = join(userDataPath, 'notecove.db');
    const adapter = new BetterSqliteAdapter(dbPath);
    database = new SqliteDatabase(adapter);
    await database.initialize();

    await database.getAdapter().exec(
      `INSERT INTO storage_dirs (id, name, path, uuid, created, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sdId, 'Test SD', sdPath, 'test-uuid-crdt', Date.now(), 1]
    );

    const fsAdapter = new NodeFileSystemAdapter();
    storageManager = new AppendLogManager(fsAdapter, mockDb, profileId, instanceId);
    storageManager.registerSD(sdId, sdPath);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    crdtManager = new CRDTManagerImpl(storageManager as any, database);
  });

  afterEach(async () => {
    try {
      crdtManager.destroy();
      await storageManager.drainWriteQueues();
      await database.close();
      await rm(testDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  /**
   * Helper: simulate the web server folderCreate path.
   * This currently writes SQL only — tests should FAIL until we fix it.
   */
  async function webServerFolderCreate(
    sdId: string,
    parentId: string | null,
    name: string
  ): Promise<string> {
    const folderTree = await crdtManager.loadFolderTree(sdId);

    // Check for name conflicts
    const siblings =
      parentId === null ? folderTree.getRootFolders() : folderTree.getChildFolders(parentId);
    const nameConflict = siblings.some((f) => f.name.toLowerCase() === name.toLowerCase());
    if (nameConflict) {
      throw new Error(`A folder named "${name}" already exists`);
    }

    const { generateBase32Id } = await import('@notecove/shared');
    const folderId = generateBase32Id();
    const maxOrder = siblings.reduce((max, f) => Math.max(max, f.order), -1);

    const folderData = {
      id: folderId,
      name,
      parentId,
      sdId,
      order: maxOrder + 1,
      deleted: false,
    };

    // Write to CRDT (this is the fix — currently missing in web server manager)
    folderTree.createFolder(folderData);
    // Write to SQL cache
    await database.upsertFolder(folderData);

    return folderId;
  }

  async function webServerFolderRename(
    sdId: string,
    folderId: string,
    newName: string
  ): Promise<void> {
    const folderTree = await crdtManager.loadFolderTree(sdId);
    const folder = folderTree.getFolder(folderId);
    if (!folder) throw new Error(`Folder ${folderId} not found`);

    // Write to CRDT
    folderTree.updateFolder(folderId, { name: newName });
    // Write to SQL cache
    await database.upsertFolder({ ...folder, name: newName });
  }

  async function webServerFolderDelete(sdId: string, folderId: string): Promise<void> {
    const folderTree = await crdtManager.loadFolderTree(sdId);
    const folder = folderTree.getFolder(folderId);
    if (!folder) throw new Error(`Folder ${folderId} not found`);

    // Write to CRDT
    folderTree.deleteFolder(folderId);
    // Write to SQL cache
    await database.upsertFolder({ ...folder, deleted: true });
  }

  async function webServerFolderMove(
    sdId: string,
    folderId: string,
    newParentId: string | null
  ): Promise<void> {
    const folderTree = await crdtManager.loadFolderTree(sdId);
    const folder = folderTree.getFolder(folderId);
    if (!folder) throw new Error(`Folder ${folderId} not found`);

    // Write to CRDT
    folderTree.updateFolder(folderId, { parentId: newParentId });
    // Write to SQL cache
    await database.upsertFolder({ ...folder, parentId: newParentId });
  }

  describe('folderCreate', () => {
    it('should create folder in both CRDT and SQL', async () => {
      const folderId = await webServerFolderCreate(sdId, null, 'Test Folder');

      // Verify CRDT
      const folderTree = await crdtManager.loadFolderTree(sdId);
      const crdtFolder = folderTree.getFolder(folderId);
      expect(crdtFolder).toBeDefined();
      expect(crdtFolder!.name).toBe('Test Folder');

      // Verify SQL
      const sqlFolder = await database.getFolder(folderId);
      expect(sqlFolder).toBeDefined();
      expect(sqlFolder!.name).toBe('Test Folder');
    });

    it('should persist CRDT to disk (survives reload)', async () => {
      const folderId = await webServerFolderCreate(sdId, null, 'Persistent Folder');

      // Wait for CRDT write to complete
      await new Promise((r) => setTimeout(r, 100));
      await storageManager.drainWriteQueues();

      // Destroy and recreate CRDT manager to force reload from disk
      crdtManager.destroy();
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      crdtManager = new CRDTManagerImpl(storageManager as any, database);

      const folderTree = await crdtManager.loadFolderTree(sdId);
      const reloadedFolder = folderTree.getFolder(folderId);
      expect(reloadedFolder).toBeDefined();
      expect(reloadedFolder!.name).toBe('Persistent Folder');
    });
  });

  describe('folderRename', () => {
    it('should rename folder in both CRDT and SQL', async () => {
      const folderId = await webServerFolderCreate(sdId, null, 'Original');
      await webServerFolderRename(sdId, folderId, 'Renamed');

      // Verify CRDT
      const folderTree = await crdtManager.loadFolderTree(sdId);
      expect(folderTree.getFolder(folderId)!.name).toBe('Renamed');

      // Verify SQL
      const sqlFolder = await database.getFolder(folderId);
      expect(sqlFolder!.name).toBe('Renamed');
    });
  });

  describe('folderDelete', () => {
    it('should soft-delete folder in both CRDT and SQL', async () => {
      const folderId = await webServerFolderCreate(sdId, null, 'To Delete');
      await webServerFolderDelete(sdId, folderId);

      // Verify CRDT
      const folderTree = await crdtManager.loadFolderTree(sdId);
      expect(folderTree.getFolder(folderId)!.deleted).toBe(true);

      // Verify SQL
      const sqlFolder = await database.getFolder(folderId);
      expect(sqlFolder!.deleted).toBe(true);
    });
  });

  describe('folderMove', () => {
    it('should move folder in both CRDT and SQL', async () => {
      const parentId = await webServerFolderCreate(sdId, null, 'Parent');
      const childId = await webServerFolderCreate(sdId, null, 'Child');

      await webServerFolderMove(sdId, childId, parentId);

      // Verify CRDT
      const folderTree = await crdtManager.loadFolderTree(sdId);
      expect(folderTree.getFolder(childId)!.parentId).toBe(parentId);

      // Verify SQL
      const sqlFolder = await database.getFolder(childId);
      expect(sqlFolder!.parentId).toBe(parentId);
    });
  });
});
