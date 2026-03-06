/**
 * Database tests
 *
 * Tests for app state, users, storage directories, sync state, and cleanup.
 * Schema, notes, folders, tags, search, links, presence, and images tests are in their own files.
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  createTestDatabase,
  cleanupTestDatabase,
  createTestNote,
  createTestUser,
  type TestDatabaseContext,
  type UUID,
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
      await ctx.db.upsertUser({ ...testUser, id: 'user-2' as UUID });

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

    it('should update storage directory path', async () => {
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
      const newPath = '/new/path/to/storage';
      await ctx.db.updateStorageDirPath('sd-1', newPath);
      const sd = await ctx.db.getStorageDir('sd-1');
      expect(sd?.path).toBe(newPath);
    });

    it('should get storage directory by UUID', async () => {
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
          id: 'note-1' as UUID,
          folderId: 'folder-1' as UUID,
          created: now,
          modified: now,
        })
      );
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-2' as UUID,
          folderId: 'folder-1' as UUID,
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
          id: 'note-1' as UUID,
          folderId: null,
          created: now,
          modified: now,
        })
      );
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-2' as UUID,
          folderId: 'folder-1' as UUID,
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
          id: 'note-1' as UUID,
          folderId: null,
          deleted: true,
          created: now,
          modified: now,
        })
      );
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-2' as UUID,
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
          id: 'old-deleted-note' as UUID,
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
          id: 'recent-deleted-note' as UUID,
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
          id: 'note-1' as UUID,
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
  });
});
