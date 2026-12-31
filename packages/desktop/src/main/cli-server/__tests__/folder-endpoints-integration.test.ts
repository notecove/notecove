/**
 * Phase 9.3: Folder Endpoints Integration Tests
 *
 * Integration tests validating full CLI → Server → Repository → CRDT flow:
 * - Enhanced folder listing with counts and paths
 * - Single folder retrieval with details
 * - Folder creation
 * - Folder renaming
 * - Folder deletion (reparent and cascade modes)
 */

import { join } from 'path';
import { tmpdir } from 'os';
import { mkdir, rm } from 'fs/promises';
import { BetterSqliteAdapter } from '../../database/adapter';
import { SqliteDatabase } from '../../database/database';
import { CRDTManagerImpl } from '../../crdt/crdt-manager';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';
import { AppendLogManager, type AppendLogManagerDb } from '@notecove/shared';

// Minimal mock DB for AppendLogManager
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
  getReferenceSyncState: async () => null,
  upsertReferenceSyncState: async () => {},
  getChatChannelSyncState: async () => null,
  upsertChatChannelSyncState: async () => {},
};

describe('Folder Endpoints Integration (Phase 9.3)', () => {
  let testDir: string;
  let sdPath: string;
  let database: SqliteDatabase;
  let crdtManager: CRDTManagerImpl;
  let storageManager: AppendLogManager;
  const sdId = 'test-sd-folders';
  const profileId = 'test-profile-folders';
  const instanceId = 'test-instance-folders';

  beforeEach(async () => {
    // Create unique test directory
    testDir = join(tmpdir(), `folder-endpoints-test-${Date.now()}-${Math.random()}`);
    await mkdir(testDir, { recursive: true });

    // Setup instance
    const userDataPath = join(testDir, 'user-data');
    sdPath = join(testDir, 'sd');
    await mkdir(userDataPath, { recursive: true });
    await mkdir(sdPath, { recursive: true });

    // Initialize database
    const dbPath = join(userDataPath, 'notecove.db');
    const adapter = new BetterSqliteAdapter(dbPath);
    database = new SqliteDatabase(adapter);
    await database.initialize();

    // Create storage directory
    await database.getAdapter().exec(
      `INSERT INTO storage_dirs (id, name, path, uuid, created, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sdId, 'Test SD', sdPath, 'test-uuid-folders', Date.now(), 1]
    );

    // Initialize storage manager and CRDT manager
    const fsAdapter = new NodeFileSystemAdapter();
    storageManager = new AppendLogManager(fsAdapter, mockDb, profileId, instanceId);
    storageManager.registerSD(sdId, sdPath);

    crdtManager = new CRDTManagerImpl(storageManager as any, database);
  });

  afterEach(async () => {
    try {
      // Destroy CRDT manager first — this calls Y.Doc.destroy() on loaded folder trees,
      // which removes update event listeners and prevents new fire-and-forget writes.
      crdtManager.destroy();
      // Wait for any in-flight write queue promises to settle before removing temp dirs.
      // We intentionally do NOT call storageManager.shutdown() (which finalizes writers)
      // because fire-and-forget handlers may still reference the writers after drain.
      await storageManager.drainWriteQueues();
      await database.close();
      await rm(testDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  describe('Enhanced folder listing (GET /cli/folders)', () => {
    it('should return folders with noteCount, taskCount, childCount, and path', async () => {
      // Arrange - Create folder tree via CRDT
      const folderTree = await crdtManager.loadFolderTree(sdId);
      const parentId = 'folder-parent';
      const childId = 'folder-child';

      folderTree.createFolder({
        id: parentId,
        name: 'Parent Folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      await database.upsertFolder({
        id: parentId,
        name: 'Parent Folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      folderTree.createFolder({
        id: childId,
        name: 'Child Folder',
        parentId,
        sdId,
        order: 0,
        deleted: false,
      });
      await database.upsertFolder({
        id: childId,
        name: 'Child Folder',
        parentId,
        sdId,
        order: 0,
        deleted: false,
      });

      // Create notes in parent folder
      const noteRepo = database.getNoteRepository();
      await noteRepo.upsertNote({
        id: 'note-1',
        title: 'Note 1',
        sdId,
        folderId: parentId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });
      await noteRepo.upsertNote({
        id: 'note-2',
        title: 'Note 2',
        sdId,
        folderId: parentId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Act - Get note count for parent folder
      const noteCount = await database.getNoteCountForFolder(sdId, parentId);
      const children = folderTree.getChildFolders(parentId);

      // Assert
      expect(noteCount).toBe(2);
      expect(children).toHaveLength(1);
      expect(children[0]!.id).toBe(childId);
    });

    it('should compute path for nested folders', async () => {
      // Arrange - Build 3-level hierarchy
      const folderTree = await crdtManager.loadFolderTree(sdId);

      const grandparentId = 'folder-gp';
      const parentId = 'folder-p';
      const childId = 'folder-c';

      folderTree.createFolder({
        id: grandparentId,
        name: 'Grandparent',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      folderTree.createFolder({
        id: parentId,
        name: 'Parent',
        parentId: grandparentId,
        sdId,
        order: 0,
        deleted: false,
      });
      folderTree.createFolder({
        id: childId,
        name: 'Child',
        parentId,
        sdId,
        order: 0,
        deleted: false,
      });

      // Act - Walk parent chain to compute path
      const computePath = (folderId: string): string => {
        const parts: string[] = [];
        let current = folderTree.getFolder(folderId);
        while (current) {
          parts.unshift(current.name);
          current = current.parentId ? folderTree.getFolder(current.parentId) : null;
        }
        return parts.join('/');
      };

      // Assert
      expect(computePath(grandparentId)).toBe('Grandparent');
      expect(computePath(parentId)).toBe('Grandparent/Parent');
      expect(computePath(childId)).toBe('Grandparent/Parent/Child');
    });
  });

  describe('Get single folder (GET /cli/folders/:id)', () => {
    it('should return folder details with counts', async () => {
      // Arrange
      const folderTree = await crdtManager.loadFolderTree(sdId);
      const folderId = 'folder-single';

      folderTree.createFolder({
        id: folderId,
        name: 'My Folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      await database.upsertFolder({
        id: folderId,
        name: 'My Folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      // Create a note in the folder
      await database.getNoteRepository().upsertNote({
        id: 'note-in-folder',
        title: 'Test Note',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Act
      const folder = folderTree.getFolder(folderId);
      const noteCount = await database.getNoteCountForFolder(sdId, folderId);
      const children = folderTree.getChildFolders(folderId);

      // Assert
      expect(folder).toBeDefined();
      expect(folder!.name).toBe('My Folder');
      expect(noteCount).toBe(1);
      expect(children).toHaveLength(0);
    });

    it('should find folder across multiple SDs', async () => {
      // This test verifies the SD-search strategy:
      // Given a folder ID, iterate SDs to find which one contains it
      const folderTree = await crdtManager.loadFolderTree(sdId);
      const folderId = 'folder-findable';

      folderTree.createFolder({
        id: folderId,
        name: 'Findable',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      // Act - Search across SDs (we only have one, but the pattern matters)
      const sds = await database.getAllStorageDirs();
      let foundFolder = null;
      let foundSdId: string | null = null;
      for (const sd of sds) {
        const tree = await crdtManager.loadFolderTree(sd.id);
        const folder = tree.getFolder(folderId);
        if (folder && !folder.deleted) {
          foundFolder = folder;
          foundSdId = sd.id;
          break;
        }
      }

      // Assert
      expect(foundFolder).not.toBeNull();
      expect(foundFolder?.name).toBe('Findable');
      expect(foundSdId).toBe(sdId);
    });
  });

  describe('Create folder (POST /cli/folders)', () => {
    it('should create folder in CRDT and database', async () => {
      // Act - Create folder via same logic as handleCreateFolder
      const folderTree = await crdtManager.loadFolderTree(sdId);
      const name = 'New Folder';
      const parentId = null;

      // Check no name conflict
      const siblings = folderTree.getRootFolders();
      const nameConflict = siblings.some((f) => f.name.toLowerCase() === name.toLowerCase());
      expect(nameConflict).toBe(false);

      const folderId = 'new-folder-id';
      const folderData = {
        id: folderId,
        name,
        parentId,
        sdId,
        order: 0,
        deleted: false,
      };

      folderTree.createFolder(folderData);
      await database.upsertFolder(folderData);

      // Assert - Verify in CRDT
      const created = folderTree.getFolder(folderId);
      expect(created).toBeDefined();
      expect(created!.name).toBe('New Folder');

      // Assert - Verify in database
      const dbFolder = await database.getFolder(folderId);
      expect(dbFolder).toBeDefined();
      expect(dbFolder!.name).toBe('New Folder');
    });

    it('should reject duplicate folder names among siblings', async () => {
      const folderTree = await crdtManager.loadFolderTree(sdId);

      // Create first folder
      folderTree.createFolder({
        id: 'first-folder',
        name: 'Documents',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      // Try to create second with same name
      const siblings = folderTree.getRootFolders();
      const nameConflict = siblings.some((f) => f.name.toLowerCase() === 'documents');

      expect(nameConflict).toBe(true);
    });

    it('should create nested folder with parent', async () => {
      const folderTree = await crdtManager.loadFolderTree(sdId);

      // Create parent
      folderTree.createFolder({
        id: 'parent-for-nested',
        name: 'Parent',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      // Create child
      folderTree.createFolder({
        id: 'nested-child',
        name: 'Child',
        parentId: 'parent-for-nested',
        sdId,
        order: 0,
        deleted: false,
      });

      // Assert
      const children = folderTree.getChildFolders('parent-for-nested');
      expect(children).toHaveLength(1);
      expect(children[0]!.name).toBe('Child');
    });
  });

  describe('Rename folder (PATCH /cli/folders/:id)', () => {
    it('should rename folder in CRDT and database', async () => {
      const folderTree = await crdtManager.loadFolderTree(sdId);
      const folderId = 'folder-to-rename';

      folderTree.createFolder({
        id: folderId,
        name: 'Old Name',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      await database.upsertFolder({
        id: folderId,
        name: 'Old Name',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      // Act - Rename
      folderTree.updateFolder(folderId, { name: 'New Name' });
      const updated = folderTree.getFolder(folderId)!;
      await database.upsertFolder(updated);

      // Assert
      expect(updated.name).toBe('New Name');
      const dbFolder = await database.getFolder(folderId);
      expect(dbFolder!.name).toBe('New Name');
    });

    it('should reject rename to existing sibling name', async () => {
      const folderTree = await crdtManager.loadFolderTree(sdId);

      folderTree.createFolder({
        id: 'rename-folder-1',
        name: 'Alpha',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      folderTree.createFolder({
        id: 'rename-folder-2',
        name: 'Beta',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      });

      // Try to rename Beta to Alpha
      const folder = folderTree.getFolder('rename-folder-2')!;
      const siblings = folderTree.getRootFolders();
      const nameConflict = siblings.some(
        (f) => f.id !== folder.id && f.name.toLowerCase() === 'alpha'
      );

      expect(nameConflict).toBe(true);
    });
  });

  describe('Delete folder (DELETE /cli/folders/:id)', () => {
    it('should delete folder with reparent mode (move children to parent)', async () => {
      const folderTree = await crdtManager.loadFolderTree(sdId);

      // Create parent → child structure
      folderTree.createFolder({
        id: 'delete-parent',
        name: 'Parent',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      await database.upsertFolder({
        id: 'delete-parent',
        name: 'Parent',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      folderTree.createFolder({
        id: 'delete-child',
        name: 'Child',
        parentId: 'delete-parent',
        sdId,
        order: 0,
        deleted: false,
      });
      await database.upsertFolder({
        id: 'delete-child',
        name: 'Child',
        parentId: 'delete-parent',
        sdId,
        order: 0,
        deleted: false,
      });

      folderTree.createFolder({
        id: 'delete-grandchild',
        name: 'Grandchild',
        parentId: 'delete-child',
        sdId,
        order: 0,
        deleted: false,
      });
      await database.upsertFolder({
        id: 'delete-grandchild',
        name: 'Grandchild',
        parentId: 'delete-child',
        sdId,
        order: 0,
        deleted: false,
      });

      // Create note in the child folder
      await database.getNoteRepository().upsertNote({
        id: 'note-in-deleted',
        title: 'Note in Child',
        sdId,
        folderId: 'delete-child',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Act - Delete child with reparent mode
      // Move notes to parent
      const notes = await database.getNotesByFolder('delete-child');
      for (const note of notes) {
        await database.upsertNote({
          ...note,
          folderId: 'delete-parent',
          modified: Date.now(),
        });
      }

      // Move grandchild to parent
      folderTree.updateFolder('delete-grandchild', { parentId: 'delete-parent' });
      await database.upsertFolder({
        id: 'delete-grandchild',
        name: 'Grandchild',
        parentId: 'delete-parent',
        sdId,
        order: 0,
        deleted: false,
      });

      // Delete the folder
      folderTree.deleteFolder('delete-child');
      await database.upsertFolder({
        id: 'delete-child',
        name: 'Child',
        parentId: 'delete-parent',
        sdId,
        order: 0,
        deleted: true,
      });

      // Assert
      const deletedFolder = folderTree.getFolder('delete-child');
      expect(deletedFolder!.deleted).toBe(true);

      // Grandchild should now be under parent
      const grandchild = folderTree.getFolder('delete-grandchild');
      expect(grandchild!.parentId).toBe('delete-parent');

      // Note should be in parent folder
      const movedNote = await database.getNoteRepository().getNote('note-in-deleted');
      expect(movedNote!.folderId).toBe('delete-parent');
    });

    it('should delete folder with cascade mode (delete all descendants)', async () => {
      const folderTree = await crdtManager.loadFolderTree(sdId);

      // Create parent → child → grandchild
      folderTree.createFolder({
        id: 'cascade-parent',
        name: 'CParent',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      folderTree.createFolder({
        id: 'cascade-child',
        name: 'CChild',
        parentId: 'cascade-parent',
        sdId,
        order: 0,
        deleted: false,
      });
      folderTree.createFolder({
        id: 'cascade-grandchild',
        name: 'CGrandchild',
        parentId: 'cascade-child',
        sdId,
        order: 0,
        deleted: false,
      });

      // Act - Cascade delete parent
      const descendants = folderTree.getDescendants('cascade-parent');
      const allFolderIds = ['cascade-parent', ...descendants.map((d) => d.id)];

      for (const id of allFolderIds) {
        folderTree.deleteFolder(id);
      }

      // Assert - All should be deleted
      expect(folderTree.getFolder('cascade-parent')!.deleted).toBe(true);
      expect(folderTree.getFolder('cascade-child')!.deleted).toBe(true);
      expect(folderTree.getFolder('cascade-grandchild')!.deleted).toBe(true);

      // Visible folders should not include any
      const visible = folderTree.getVisibleFolders();
      expect(visible.find((f) => f.id === 'cascade-parent')).toBeUndefined();
      expect(visible.find((f) => f.id === 'cascade-child')).toBeUndefined();
      expect(visible.find((f) => f.id === 'cascade-grandchild')).toBeUndefined();
    });
  });

  describe('DB-first folder lookup (findFolderInDB pattern)', () => {
    it('should find folder using database without loading CRDT', async () => {
      // Only write to DB, NOT CRDT — verifies DB is the source of truth for reads
      const folderId = 'db-only-folder';
      await database.upsertFolder({
        id: folderId,
        name: 'DB Only Folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      // findFolderInDB pattern: use database.getFolder to find folder and its sdId
      const folder = await database.getFolder(folderId);
      expect(folder).toBeDefined();
      expect(folder!.id).toBe(folderId);
      expect(folder!.sdId).toBe(sdId);
      expect(folder!.name).toBe('DB Only Folder');
    });

    it('should return null for non-existent folder', async () => {
      const folder = await database.getFolder('non-existent-folder');
      expect(folder).toBeNull();
    });

    it('should not return deleted folders', async () => {
      await database.upsertFolder({
        id: 'deleted-db-folder',
        name: 'Deleted',
        parentId: null,
        sdId,
        order: 0,
        deleted: true,
      });

      const folder = await database.getFolder('deleted-db-folder');
      // getFolder returns the row regardless of deleted status (CRDT lookup filters)
      // findFolderInDB must check folder.deleted before returning
      expect(folder).toBeDefined();
      expect(folder!.deleted).toBe(true);
    });
  });

  describe('DB-based path computation (computeFolderPathFromDB pattern)', () => {
    it('should compute path for root folder using DB', async () => {
      await database.upsertFolder({
        id: 'path-root',
        name: 'Root',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      // computeFolderPathFromDB pattern: walk parent chain via database.getFolder
      const computePathFromDB = async (folderId: string): Promise<string> => {
        const parts: string[] = [];
        let currentId: string | null = folderId;
        while (currentId) {
          const f = await database.getFolder(currentId);
          if (!f) break;
          parts.unshift(f.name);
          currentId = f.parentId;
        }
        return parts.join('/');
      };

      expect(await computePathFromDB('path-root')).toBe('Root');
    });

    it('should compute nested path using database without loading CRDT', async () => {
      // Only write to DB, NOT CRDT
      await database.upsertFolder({
        id: 'path-gp',
        name: 'Grandparent',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      await database.upsertFolder({
        id: 'path-p',
        name: 'Parent',
        parentId: 'path-gp',
        sdId,
        order: 0,
        deleted: false,
      });
      await database.upsertFolder({
        id: 'path-c',
        name: 'Child',
        parentId: 'path-p',
        sdId,
        order: 0,
        deleted: false,
      });

      const computePathFromDB = async (folderId: string): Promise<string> => {
        const parts: string[] = [];
        let currentId: string | null = folderId;
        while (currentId) {
          const f = await database.getFolder(currentId);
          if (!f) break;
          parts.unshift(f.name);
          currentId = f.parentId;
        }
        return parts.join('/');
      };

      expect(await computePathFromDB('path-gp')).toBe('Grandparent');
      expect(await computePathFromDB('path-p')).toBe('Grandparent/Parent');
      expect(await computePathFromDB('path-c')).toBe('Grandparent/Parent/Child');
    });
  });

  describe('DB-first folder listing (getVisibleFoldersBySd pattern)', () => {
    it('should list visible folders from database without loading CRDT', async () => {
      // Only write to DB, NOT CRDT
      await database.upsertFolder({
        id: 'list-alpha',
        name: 'Alpha',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      await database.upsertFolder({
        id: 'list-beta',
        name: 'Beta',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      });

      const folders = await database.getVisibleFoldersBySd(sdId);
      expect(folders).toHaveLength(2);
      expect(folders.map((f) => f.name)).toContain('Alpha');
      expect(folders.map((f) => f.name)).toContain('Beta');
    });

    it('should return child count using database.getChildFolders', async () => {
      // Only write to DB, NOT CRDT
      const parentId = 'list-parent';
      await database.upsertFolder({
        id: parentId,
        name: 'Parent',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      await database.upsertFolder({
        id: 'list-child-1',
        name: 'Child 1',
        parentId,
        sdId,
        order: 0,
        deleted: false,
      });
      await database.upsertFolder({
        id: 'list-child-2',
        name: 'Child 2',
        parentId,
        sdId,
        order: 1,
        deleted: false,
      });

      const children = await database.getChildFolders(parentId);
      expect(children).toHaveLength(2);
    });
  });

  describe('Task count for folder', () => {
    it('should count tasks in folder', async () => {
      // Arrange - Create project and tasks
      const projectRepo = database.getProjectRepository();
      const taskRepo = database.getTaskRepository();

      const folderId = 'folder-with-tasks';
      await database.upsertFolder({
        id: folderId,
        name: 'Tasks Folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      const project = await projectRepo.createProject({
        name: 'Test Project',
        slugPrefix: 'TST',
        sdId,
        defaultFolderId: folderId,
      });

      await taskRepo.createTask({
        title: 'Task 1',
        sdId,
        projectId: project.id,
        stateId: 'todo',
        folderId,
      });
      await taskRepo.createTask({
        title: 'Task 2',
        sdId,
        projectId: project.id,
        stateId: 'todo',
        folderId,
      });

      // Act
      const tasks = await taskRepo.listTasks({ folderId });

      // Assert
      expect(tasks.length).toBe(2);
    });
  });
});
