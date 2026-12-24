/**
 * Database tests
 *
 * Tests for app state, users, storage directories, sync state, and cleanup.
 * Schema, notes, folders, tags, search, links, presence, and images tests are in their own files.
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  createTestDatabase,
  cleanupTestDatabase,
  createTestNote,
  createTestUser,
  type TestDatabaseContext,
  type EntityId,
} from './test-utils';

describe('SqliteDatabase', () => {
  let ctx: TestDatabaseContext;

  beforeEach(async () => {
    ctx = await createTestDatabase();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  describe('App state operations', () => {
    it('should set and get app state', async () => {
      await ctx.db.setState('key1', 'value1');
      const value = await ctx.db.getState('key1');
      expect(value).toBe('value1');
    });

    it('should update existing state', async () => {
      await ctx.db.setState('key1', 'value1');
      await ctx.db.setState('key1', 'value2');
      const value = await ctx.db.getState('key1');
      expect(value).toBe('value2');
    });

    it('should delete state', async () => {
      await ctx.db.setState('key1', 'value1');
      await ctx.db.deleteState('key1');
      const value = await ctx.db.getState('key1');
      expect(value).toBeNull();
    });

    it('should get all state', async () => {
      await ctx.db.setState('key1', 'value1');
      await ctx.db.setState('key2', 'value2');

      const allState = await ctx.db.getAllState();
      expect(allState).toHaveLength(2);
    });
  });

  describe('User operations', () => {
    it('should upsert a user', async () => {
      const testUser = createTestUser();
      await ctx.db.upsertUser(testUser);
      const retrieved = await ctx.db.getUser(testUser.id);
      expect(retrieved).toEqual(testUser);
    });

    it('should update existing user', async () => {
      const testUser = createTestUser();
      await ctx.db.upsertUser(testUser);
      const updated = { ...testUser, username: 'newname' };
      await ctx.db.upsertUser(updated);
      const retrieved = await ctx.db.getUser(testUser.id);
      expect(retrieved!.username).toBe('newname');
    });

    it('should get all users', async () => {
      const testUser = createTestUser();
      await ctx.db.upsertUser(testUser);
      await ctx.db.upsertUser({ ...testUser, id: 'user-2' as EntityId });

      const users = await ctx.db.getAllUsers();
      expect(users).toHaveLength(2);
    });
  });

  describe('Storage Directories', () => {
    let sdTestDir: string;

    beforeEach(async () => {
      sdTestDir = join(tmpdir(), `sd-test-${Date.now()}-${Math.random()}`);
    });

    afterEach(async () => {
      try {
        await rm(sdTestDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
    });

    it('should create a storage directory', async () => {
      const sd = await ctx.db.createStorageDir('sd-1', 'My Storage', sdTestDir);
      expect(sd.id).toBe('sd-1');
      expect(sd.name).toBe('My Storage');
      expect(sd.path).toBe(sdTestDir);
      // First storage directory is automatically made active
      expect(sd.isActive).toBe(true);
    });

    it('should get storage directory by id', async () => {
      await ctx.db.createStorageDir('sd-1', 'My Storage', sdTestDir);
      const sd = await ctx.db.getStorageDir('sd-1');
      expect(sd).not.toBeNull();
      expect(sd?.name).toBe('My Storage');
    });

    it('should return null for non-existent storage directory', async () => {
      const sd = await ctx.db.getStorageDir('non-existent');
      expect(sd).toBeNull();
    });

    it('should get all storage directories', async () => {
      const sd1Path = join(sdTestDir, 'sd1');
      const sd2Path = join(sdTestDir, 'sd2');
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sd1Path);
      await ctx.db.createStorageDir('sd-2', 'Storage 2', sd2Path);
      const sds = await ctx.db.getAllStorageDirs();
      expect(sds.length).toBe(2);
    });

    it('should set and get active storage directory', async () => {
      const sd1Path = join(sdTestDir, 'sd1');
      const sd2Path = join(sdTestDir, 'sd2');
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sd1Path);
      await ctx.db.createStorageDir('sd-2', 'Storage 2', sd2Path);

      await ctx.db.setActiveStorageDir('sd-1');
      const active = await ctx.db.getActiveStorageDir();
      expect(active?.id).toBe('sd-1');

      // Change active
      await ctx.db.setActiveStorageDir('sd-2');
      const newActive = await ctx.db.getActiveStorageDir();
      expect(newActive?.id).toBe('sd-2');
    });

    it('should delete storage directory', async () => {
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
      await ctx.db.deleteStorageDir('sd-1');
      const sd = await ctx.db.getStorageDir('sd-1');
      expect(sd).toBeNull();
    });

    it('should delete projects when SD is deleted', async () => {
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
      const projectRepo = ctx.db.getProjectRepository();
      await projectRepo.createProject({
        sdId: 'sd-1',
        name: 'Test Project',
        slugPrefix: 'TST',
      });

      // Verify project exists
      const projectsBefore = await projectRepo.listProjects('sd-1');
      expect(projectsBefore).toHaveLength(1);

      await ctx.db.deleteStorageDir('sd-1');

      // Project should be gone
      const projectsAfter = await projectRepo.listProjects('sd-1');
      expect(projectsAfter).toHaveLength(0);
    });

    it('should delete projects with tasks when SD is deleted (FK ordering)', async () => {
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
      const projectRepo = ctx.db.getProjectRepository();
      const project = await projectRepo.createProject({
        sdId: 'sd-1',
        name: 'Test Project',
        slugPrefix: 'TST',
      });

      // Create a note and a task referencing the project
      // (tasks.note_id → notes.id CASCADE, tasks.project_id → projects.id NO CASCADE)
      await ctx.db.upsertNote(
        createTestNote({ id: 'task-note-1' as EntityId, sdId: 'sd-1', folderId: null })
      );
      const adapter = ctx.db.getAdapter();
      const states = await projectRepo.getStates(project.id);
      const defaultState = states[0]!;
      await adapter.exec(
        `INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified) VALUES (?, ?, ?, 3, ?, ?)`,
        ['task-note-1', project.id, defaultState.id, Date.now(), Date.now()]
      );

      // This must not throw FOREIGN KEY constraint failed
      await ctx.db.deleteStorageDir('sd-1');

      const projectsAfter = await projectRepo.listProjects('sd-1');
      expect(projectsAfter).toHaveLength(0);
    });

    it('should delete smart folders when SD is deleted', async () => {
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
      const sfRepo = ctx.db.getSmartFolderRepository();
      await sfRepo.upsertSmartFolder({
        id: 'sf-1',
        sdId: 'sd-1',
        name: 'Test Smart Folder',
        icon: '📁',
        filterJson: '{}',
        sortJson: '{}',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        order: 0,
      });

      // Verify smart folder exists
      const sfBefore = await sfRepo.getSmartFoldersBySd('sd-1');
      expect(sfBefore).toHaveLength(1);

      await ctx.db.deleteStorageDir('sd-1');

      // Smart folder should be gone
      const sfAfter = await sfRepo.getSmartFoldersBySd('sd-1');
      expect(sfAfter).toHaveLength(0);
    });

    it('should delete smart folder item positions when SD is deleted', async () => {
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
      const sfRepo = ctx.db.getSmartFolderRepository();
      await sfRepo.upsertSmartFolder({
        id: 'sf-1',
        sdId: 'sd-1',
        name: 'Test SF',
        icon: '📁',
        filterJson: '{}',
        sortJson: '{}',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        order: 0,
      });
      await sfRepo.upsertItemPosition('sf-1', 'item-1', 'note', 'a0');

      await ctx.db.deleteStorageDir('sd-1');

      // Item positions should be gone
      const positions = await sfRepo.getItemPositions('sf-1');
      expect(positions).toHaveLength(0);
    });

    it('should delete sync state tables when SD is deleted', async () => {
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
      const adapter = ctx.db.getAdapter();

      // Insert sync state records
      await adapter.exec(
        `INSERT INTO folder_sync_state (sd_id, vector_clock, document_state, updated_at) VALUES (?, '{}', '', ?)`,
        ['sd-1', Date.now()]
      );
      await adapter.exec(
        `INSERT INTO smart_folder_sync_state (sd_id, vector_clock, document_state, updated_at) VALUES (?, '{}', '', ?)`,
        ['sd-1', Date.now()]
      );
      await adapter.exec(
        `INSERT INTO projects_sync_state (sd_id, vector_clock, document_state, updated_at) VALUES (?, '{}', '', ?)`,
        ['sd-1', Date.now()]
      );

      await ctx.db.deleteStorageDir('sd-1');

      // All sync state should be gone
      const folderSync = await adapter.get('SELECT * FROM folder_sync_state WHERE sd_id = ?', [
        'sd-1',
      ]);
      const sfSync = await adapter.get('SELECT * FROM smart_folder_sync_state WHERE sd_id = ?', [
        'sd-1',
      ]);
      const projSync = await adapter.get('SELECT * FROM projects_sync_state WHERE sd_id = ?', [
        'sd-1',
      ]);
      expect(folderSync).toBeNull();
      expect(sfSync).toBeNull();
      expect(projSync).toBeNull();
    });

    it('should update storage directory path', async () => {
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
      const newPath = '/new/path/to/storage';
      await ctx.db.updateStorageDirPath('sd-1', newPath);
      const sd = await ctx.db.getStorageDir('sd-1');
      expect(sd?.path).toBe(newPath);
    });

    it('should get storage directory by EntityId', async () => {
      const sd = await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
      expect(sd.uuid).toBeDefined();
      const found = await ctx.db.getStorageDirByUuid(sd.uuid!);
      expect(found?.id).toBe('sd-1');
    });

    describe('updateStorageDirName', () => {
      it('should rename a storage directory', async () => {
        await ctx.db.createStorageDir('sd-1', 'Original Name', sdTestDir);
        await ctx.db.updateStorageDirName('sd-1', 'New Name');
        const sd = await ctx.db.getStorageDir('sd-1');
        expect(sd?.name).toBe('New Name');
      });

      it('should trim whitespace from name', async () => {
        await ctx.db.createStorageDir('sd-1', 'Original', sdTestDir);
        await ctx.db.updateStorageDirName('sd-1', '  Trimmed Name  ');
        const sd = await ctx.db.getStorageDir('sd-1');
        expect(sd?.name).toBe('Trimmed Name');
      });

      it('should reject empty name', async () => {
        await ctx.db.createStorageDir('sd-1', 'Original', sdTestDir);
        await expect(ctx.db.updateStorageDirName('sd-1', '')).rejects.toThrow(
          'Storage directory name cannot be empty'
        );
      });

      it('should reject whitespace-only name', async () => {
        await ctx.db.createStorageDir('sd-1', 'Original', sdTestDir);
        await expect(ctx.db.updateStorageDirName('sd-1', '   ')).rejects.toThrow(
          'Storage directory name cannot be empty'
        );
      });

      it('should reject name longer than 255 characters', async () => {
        await ctx.db.createStorageDir('sd-1', 'Original', sdTestDir);
        const longName = 'a'.repeat(256);
        await expect(ctx.db.updateStorageDirName('sd-1', longName)).rejects.toThrow(
          'Storage directory name cannot exceed 255 characters'
        );
      });

      it('should accept name exactly 255 characters', async () => {
        await ctx.db.createStorageDir('sd-1', 'Original', sdTestDir);
        const maxName = 'a'.repeat(255);
        await ctx.db.updateStorageDirName('sd-1', maxName);
        const sd = await ctx.db.getStorageDir('sd-1');
        expect(sd?.name).toBe(maxName);
      });

      it('should reject duplicate name', async () => {
        const sd1Path = join(sdTestDir, 'sd1');
        const sd2Path = join(sdTestDir, 'sd2');
        await ctx.db.createStorageDir('sd-1', 'First', sd1Path);
        await ctx.db.createStorageDir('sd-2', 'Second', sd2Path);
        await expect(ctx.db.updateStorageDirName('sd-2', 'First')).rejects.toThrow(
          'A storage directory with this name already exists'
        );
      });

      it('should allow renaming to same name (no-op)', async () => {
        await ctx.db.createStorageDir('sd-1', 'Same Name', sdTestDir);
        // Should not throw - renaming to same name is allowed
        await ctx.db.updateStorageDirName('sd-1', 'Same Name');
        const sd = await ctx.db.getStorageDir('sd-1');
        expect(sd?.name).toBe('Same Name');
      });

      it('should allow renaming to same name with different whitespace', async () => {
        await ctx.db.createStorageDir('sd-1', 'Trimmed', sdTestDir);
        // After trimming, this is the same name - should succeed
        await ctx.db.updateStorageDirName('sd-1', '  Trimmed  ');
        const sd = await ctx.db.getStorageDir('sd-1');
        expect(sd?.name).toBe('Trimmed');
      });

      it('should throw error for non-existent SD', async () => {
        await expect(ctx.db.updateStorageDirName('non-existent', 'New Name')).rejects.toThrow(
          'Storage directory not found'
        );
      });
    });
  });

  describe('Note Counts', () => {
    let sdTestDir: string;
    const now = Date.now();

    beforeEach(async () => {
      sdTestDir = join(tmpdir(), `sd-count-test-${Date.now()}-${Math.random()}`);
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
    });

    afterEach(async () => {
      try {
        await rm(sdTestDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
    });

    it('should get note count for folder', async () => {
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-1' as EntityId,
          folderId: 'folder-1' as EntityId,
          created: now,
          modified: now,
        })
      );
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-2' as EntityId,
          folderId: 'folder-1' as EntityId,
          created: now,
          modified: now,
        })
      );

      const count = await ctx.db.getNoteCountForFolder('sd-1', 'folder-1');
      expect(count).toBe(2);
    });

    it('should get all notes count for SD', async () => {
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-1' as EntityId,
          folderId: null,
          created: now,
          modified: now,
        })
      );
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-2' as EntityId,
          folderId: 'folder-1' as EntityId,
          created: now,
          modified: now,
        })
      );

      const count = await ctx.db.getAllNotesCount('sd-1');
      expect(count).toBe(2);
    });

    it('should get deleted note count', async () => {
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-1' as EntityId,
          folderId: null,
          deleted: true,
          created: now,
          modified: now,
        })
      );
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-2' as EntityId,
          folderId: null,
          deleted: false,
          created: now,
          modified: now,
        })
      );

      const count = await ctx.db.getDeletedNoteCount('sd-1');
      expect(count).toBe(1);
    });
  });

  describe('Note Sync State', () => {
    let sdTestDir: string;

    beforeEach(async () => {
      sdTestDir = join(tmpdir(), `sd-sync-test-${Date.now()}-${Math.random()}`);
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
    });

    afterEach(async () => {
      try {
        await rm(sdTestDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
    });

    it('should upsert and get note sync state', async () => {
      await ctx.db.upsertNoteSyncState({
        noteId: 'note-1',
        sdId: 'sd-1',
        vectorClock: JSON.stringify({}),
        documentState: new Uint8Array([1, 2, 3]),
        updatedAt: Date.now(),
      });

      const state = await ctx.db.getNoteSyncState('note-1', 'sd-1');
      expect(state).not.toBeNull();
      expect(state?.noteId).toBe('note-1');
    });

    it('should get note sync states by SD', async () => {
      await ctx.db.upsertNoteSyncState({
        noteId: 'note-1',
        sdId: 'sd-1',
        vectorClock: JSON.stringify({}),
        documentState: new Uint8Array([1, 2, 3]),
        updatedAt: Date.now(),
      });
      await ctx.db.upsertNoteSyncState({
        noteId: 'note-2',
        sdId: 'sd-1',
        vectorClock: JSON.stringify({}),
        documentState: new Uint8Array([4, 5, 6]),
        updatedAt: Date.now(),
      });

      const states = await ctx.db.getNoteSyncStatesBySd('sd-1');
      expect(states.length).toBe(2);
    });

    it('should delete note sync state', async () => {
      await ctx.db.upsertNoteSyncState({
        noteId: 'note-1',
        sdId: 'sd-1',
        vectorClock: JSON.stringify({}),
        documentState: new Uint8Array([1, 2, 3]),
        updatedAt: Date.now(),
      });
      await ctx.db.deleteNoteSyncState('note-1', 'sd-1');
      const state = await ctx.db.getNoteSyncState('note-1', 'sd-1');
      expect(state).toBeNull();
    });

    it('should delete all note sync states by SD', async () => {
      await ctx.db.upsertNoteSyncState({
        noteId: 'note-1',
        sdId: 'sd-1',
        vectorClock: JSON.stringify({}),
        documentState: new Uint8Array([1, 2, 3]),
        updatedAt: Date.now(),
      });
      await ctx.db.deleteNoteSyncStatesBySd('sd-1');
      const states = await ctx.db.getNoteSyncStatesBySd('sd-1');
      expect(states.length).toBe(0);
    });
  });

  describe('Folder Sync State', () => {
    let sdTestDir: string;

    beforeEach(async () => {
      sdTestDir = join(tmpdir(), `sd-folder-sync-test-${Date.now()}-${Math.random()}`);
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
    });

    afterEach(async () => {
      try {
        await rm(sdTestDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
    });

    it('should upsert and get folder sync state', async () => {
      await ctx.db.upsertFolderSyncState({
        sdId: 'sd-1',
        vectorClock: JSON.stringify({}),
        documentState: new Uint8Array([1, 2, 3]),
        updatedAt: Date.now(),
      });

      const state = await ctx.db.getFolderSyncState('sd-1');
      expect(state).not.toBeNull();
      expect(state?.sdId).toBe('sd-1');
    });

    it('should delete folder sync state', async () => {
      await ctx.db.upsertFolderSyncState({
        sdId: 'sd-1',
        vectorClock: JSON.stringify({}),
        documentState: new Uint8Array([1, 2, 3]),
        updatedAt: Date.now(),
      });
      await ctx.db.deleteFolderSyncState('sd-1');
      const state = await ctx.db.getFolderSyncState('sd-1');
      expect(state).toBeNull();
    });
  });

  describe('Auto Cleanup Deleted Notes', () => {
    let sdTestDir: string;

    beforeEach(async () => {
      sdTestDir = join(tmpdir(), `sd-cleanup-test-${Date.now()}-${Math.random()}`);
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
    });

    afterEach(async () => {
      try {
        await rm(sdTestDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
    });

    it('should identify notes deleted beyond threshold', async () => {
      const oldDate = Date.now() - 31 * 24 * 60 * 60 * 1000; // 31 days ago
      await ctx.db.upsertNote(
        createTestNote({
          id: 'old-deleted-note' as EntityId,
          title: 'Old Deleted',
          folderId: null,
          deleted: true,
          created: oldDate,
          modified: oldDate,
        })
      );

      const recentDate = Date.now() - 5 * 24 * 60 * 60 * 1000; // 5 days ago
      await ctx.db.upsertNote(
        createTestNote({
          id: 'recent-deleted-note' as EntityId,
          title: 'Recent Deleted',
          folderId: null,
          deleted: true,
          created: recentDate,
          modified: recentDate,
        })
      );

      // autoCleanupDeletedNotes only returns IDs, it doesn't delete
      const noteIdsToCleanup = await ctx.db.autoCleanupDeletedNotes(30);
      expect(noteIdsToCleanup).toContain('old-deleted-note');
      expect(noteIdsToCleanup).not.toContain('recent-deleted-note');
    });
  });

  describe('Schema Version', () => {
    it('should get current version', async () => {
      const version = await ctx.db.getCurrentVersion();
      expect(version).toBeGreaterThanOrEqual(15);
    });

    it('should get version history', async () => {
      const history = await ctx.db.getVersionHistory();
      expect(history.length).toBeGreaterThan(0);
      expect(history.some((v) => v.version === 8)).toBe(true);
    });
  });

  describe('Orphaned Data Cleanup', () => {
    let sdTestDir1: string;

    beforeEach(async () => {
      sdTestDir1 = join(tmpdir(), `sd-cleanup-test1-${Date.now()}-${Math.random()}`);
    });

    afterEach(async () => {
      try {
        await rm(sdTestDir1, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
    });

    it('should return cleanup stats even when no orphaned data exists', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

      // Create an SD with notes and folders
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir1);
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-1' as EntityId,
          folderId: null,
        })
      );

      // Run cleanup (should find nothing to clean)
      const result = await ctx.db.cleanupOrphanedData();

      expect(result.notesDeleted).toBe(0);
      expect(result.foldersDeleted).toBe(0);
      expect(result.tagAssociationsDeleted).toBe(0);
      expect(result.unusedTagsDeleted).toBe(0);

      // Should have logged the cleanup message
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('[Database] Cleaning up'));

      consoleSpy.mockRestore();
    });

    it('should handle cleanup with logging', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

      // Run cleanup on empty database
      const result = await ctx.db.cleanupOrphanedData();

      // Verify result structure
      expect(typeof result.notesDeleted).toBe('number');
      expect(typeof result.foldersDeleted).toBe('number');
      expect(typeof result.tagAssociationsDeleted).toBe('number');
      expect(typeof result.unusedTagsDeleted).toBe('number');

      consoleSpy.mockRestore();
    });

    it('should not delete tags referenced in smart folder filters', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

      // Create a storage dir (required for smart folder sd_id FK)
      const sdDir = join(tmpdir(), `sd-tag-sf-test-${Date.now()}`);
      await ctx.db.createStorageDir('sd-sf-tag-test', 'Test SD', sdDir);

      // Insert a tag directly (no note_tags association)
      const adapter = ctx.db.getAdapter();
      await adapter.exec("INSERT INTO tags (id, name) VALUES ('tag-in-sf-filter', 'mytag')");

      // Insert a second tag that has no note_tags AND no smart folder reference
      await adapter.exec("INSERT INTO tags (id, name) VALUES ('tag-orphan', 'orphan')");

      // Create a smart folder that references the first tag in includeTagIds
      const sf = ctx.db.getSmartFolderRepository();
      await sf.upsertSmartFolder({
        id: 'sf-test-1',
        sdId: 'sd-sf-tag-test',
        name: 'Test SF',
        icon: '📁',
        filterJson: JSON.stringify({
          version: 1,
          itemTypes: ['task'],
          folderIds: null,
          includeSubfolders: false,
          tagFilter: { includeTagIds: ['tag-in-sf-filter'], excludeTagIds: null },
          textSearch: null,
          createdAfter: null,
          createdBefore: null,
          modifiedAfter: null,
          modifiedBefore: null,
          combineMode: 'and',
        }),
        sortJson: JSON.stringify({}),
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        order: 0,
      });

      const result = await ctx.db.cleanupOrphanedData();

      // The orphan tag (not referenced anywhere) should be deleted
      expect(result.unusedTagsDeleted).toBe(1);

      // The tag referenced by the smart folder should still exist
      const surviving = await adapter.get<{ id: string }>(
        "SELECT id FROM tags WHERE id = 'tag-in-sf-filter'"
      );
      expect(surviving).toBeTruthy();

      // The orphan tag should be gone
      const orphan = await adapter.get<{ id: string }>(
        "SELECT id FROM tags WHERE id = 'tag-orphan'"
      );
      expect(orphan).toBeNull();

      consoleSpy.mockRestore();
    });

    it('should clean up orphaned projects from deleted SDs', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

      // Create SD, then project, then delete SD directly (simulating orphan)
      await ctx.db.createStorageDir('sd-orphan', 'Orphan SD', sdTestDir1);
      const projectRepo = ctx.db.getProjectRepository();
      await projectRepo.createProject({
        sdId: 'sd-orphan',
        name: 'Orphaned Project',
        slugPrefix: 'ORP',
      });

      // Delete SD directly without going through deleteStorageDir (to create orphan)
      const adapter = ctx.db.getAdapter();
      await adapter.exec('DELETE FROM storage_dirs WHERE id = ?', ['sd-orphan']);

      // Verify project is orphaned
      const orphaned = await adapter.get("SELECT * FROM projects WHERE sd_id = 'sd-orphan'");
      expect(orphaned).toBeTruthy();

      const result = await ctx.db.cleanupOrphanedData();
      expect(result.projectsDeleted).toBeGreaterThan(0);

      // Project should be gone
      const afterCleanup = await adapter.get("SELECT * FROM projects WHERE sd_id = 'sd-orphan'");
      expect(afterCleanup).toBeNull();

      consoleSpy.mockRestore();
    });

    it('should clean up orphaned smart folders from deleted SDs', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

      await ctx.db.createStorageDir('sd-orphan', 'Orphan SD', sdTestDir1);
      const sfRepo = ctx.db.getSmartFolderRepository();
      await sfRepo.upsertSmartFolder({
        id: 'sf-orphan',
        sdId: 'sd-orphan',
        name: 'Orphaned SF',
        icon: '📁',
        filterJson: '{}',
        sortJson: '{}',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        order: 0,
      });

      // Delete SD directly to create orphan
      const adapter = ctx.db.getAdapter();
      await adapter.exec('DELETE FROM storage_dirs WHERE id = ?', ['sd-orphan']);

      const result = await ctx.db.cleanupOrphanedData();
      expect(result.smartFoldersDeleted).toBeGreaterThan(0);

      // Smart folder should be gone
      const afterCleanup = await adapter.get(
        "SELECT * FROM smart_folders WHERE sd_id = 'sd-orphan'"
      );
      expect(afterCleanup).toBeNull();

      consoleSpy.mockRestore();
    });
  });
});
