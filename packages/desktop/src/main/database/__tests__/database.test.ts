/**
 * Database tests
 *
 * Tests for app state, users, storage directories, sync state, cleanup, presence cache, and images.
 * Schema, notes, folders, tags, search, and links tests are in their own files.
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
  createTestImage,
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
  });

  describe('Profile Presence Cache', () => {
    let sdTestDir: string;

    beforeEach(async () => {
      sdTestDir = join(tmpdir(), `sd-presence-test-${Date.now()}-${Math.random()}`);
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
    });

    afterEach(async () => {
      try {
        await rm(sdTestDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
    });

    it('should upsert and get profile presence cache', async () => {
      const presence = {
        profileId: 'profile-1',
        instanceId: 'instance-1',
        sdId: 'sd-1',
        profileName: 'Test Profile',
        user: '@testuser',
        username: 'Test User',
        hostname: 'test-host',
        platform: 'darwin',
        appVersion: '1.0.0',
        lastUpdated: Date.now(),
        cachedAt: Date.now(),
      };

      await ctx.db.upsertProfilePresenceCache(presence);
      const retrieved = await ctx.db.getProfilePresenceCache('profile-1', 'sd-1');

      expect(retrieved).not.toBeNull();
      expect(retrieved?.profileId).toBe('profile-1');
      expect(retrieved?.instanceId).toBe('instance-1');
      expect(retrieved?.profileName).toBe('Test Profile');
      expect(retrieved?.user).toBe('@testuser');
      expect(retrieved?.hostname).toBe('test-host');
    });

    it('should return null for non-existent presence cache', async () => {
      const retrieved = await ctx.db.getProfilePresenceCache('non-existent', 'sd-1');
      expect(retrieved).toBeNull();
    });

    it('should get presence cache by instance ID', async () => {
      const presence = {
        profileId: 'profile-1',
        instanceId: 'instance-123',
        sdId: 'sd-1',
        profileName: 'Test Profile',
        user: '@testuser',
        username: 'Test User',
        hostname: 'test-host',
        platform: 'darwin',
        appVersion: '1.0.0',
        lastUpdated: Date.now(),
        cachedAt: Date.now(),
      };

      await ctx.db.upsertProfilePresenceCache(presence);
      const retrieved = await ctx.db.getProfilePresenceCacheByInstanceId('instance-123', 'sd-1');

      expect(retrieved).not.toBeNull();
      expect(retrieved?.instanceId).toBe('instance-123');
      expect(retrieved?.profileId).toBe('profile-1');
    });

    it('should return null for non-existent instance ID', async () => {
      const retrieved = await ctx.db.getProfilePresenceCacheByInstanceId('non-existent', 'sd-1');
      expect(retrieved).toBeNull();
    });

    it('should get all presence caches for an SD', async () => {
      const presence1 = {
        profileId: 'profile-1',
        instanceId: 'instance-1',
        sdId: 'sd-1',
        profileName: 'Profile 1',
        user: '@user1',
        username: 'User 1',
        hostname: 'host-1',
        platform: 'darwin',
        appVersion: '1.0.0',
        lastUpdated: Date.now(),
        cachedAt: Date.now(),
      };
      const presence2 = {
        profileId: 'profile-2',
        instanceId: 'instance-2',
        sdId: 'sd-1',
        profileName: 'Profile 2',
        user: '@user2',
        username: 'User 2',
        hostname: 'host-2',
        platform: 'win32',
        appVersion: '1.0.0',
        lastUpdated: Date.now(),
        cachedAt: Date.now(),
      };

      await ctx.db.upsertProfilePresenceCache(presence1);
      await ctx.db.upsertProfilePresenceCache(presence2);

      const presences = await ctx.db.getProfilePresenceCacheBySd('sd-1');
      expect(presences).toHaveLength(2);
      expect(presences.map((p) => p.profileId)).toContain('profile-1');
      expect(presences.map((p) => p.profileId)).toContain('profile-2');
    });

    it('should return empty array for SD with no presence caches', async () => {
      const presences = await ctx.db.getProfilePresenceCacheBySd('sd-1');
      expect(presences).toEqual([]);
    });

    it('should update existing presence on upsert', async () => {
      const presence = {
        profileId: 'profile-1',
        instanceId: 'instance-1',
        sdId: 'sd-1',
        profileName: 'Original Name',
        user: '@user',
        username: 'User',
        hostname: 'host',
        platform: 'darwin',
        appVersion: '1.0.0',
        lastUpdated: Date.now(),
        cachedAt: Date.now(),
      };

      await ctx.db.upsertProfilePresenceCache(presence);

      // Update the presence
      const updatedPresence = {
        ...presence,
        profileName: 'Updated Name',
        hostname: 'new-host',
      };
      await ctx.db.upsertProfilePresenceCache(updatedPresence);

      const retrieved = await ctx.db.getProfilePresenceCache('profile-1', 'sd-1');
      expect(retrieved?.profileName).toBe('Updated Name');
      expect(retrieved?.hostname).toBe('new-host');
    });

    it('should delete profile presence cache', async () => {
      const presence = {
        profileId: 'profile-1',
        instanceId: 'instance-1',
        sdId: 'sd-1',
        profileName: 'Test Profile',
        user: '@user',
        username: 'User',
        hostname: 'host',
        platform: 'darwin',
        appVersion: '1.0.0',
        lastUpdated: Date.now(),
        cachedAt: Date.now(),
      };

      await ctx.db.upsertProfilePresenceCache(presence);
      await ctx.db.deleteProfilePresenceCache('profile-1', 'sd-1');

      const retrieved = await ctx.db.getProfilePresenceCache('profile-1', 'sd-1');
      expect(retrieved).toBeNull();
    });

    it('should delete all presence caches for an SD', async () => {
      const presence1 = {
        profileId: 'profile-1',
        instanceId: 'instance-1',
        sdId: 'sd-1',
        profileName: 'Profile 1',
        user: '@user1',
        username: 'User 1',
        hostname: 'host-1',
        platform: 'darwin',
        appVersion: '1.0.0',
        lastUpdated: Date.now(),
        cachedAt: Date.now(),
      };
      const presence2 = {
        profileId: 'profile-2',
        instanceId: 'instance-2',
        sdId: 'sd-1',
        profileName: 'Profile 2',
        user: '@user2',
        username: 'User 2',
        hostname: 'host-2',
        platform: 'win32',
        appVersion: '1.0.0',
        lastUpdated: Date.now(),
        cachedAt: Date.now(),
      };

      await ctx.db.upsertProfilePresenceCache(presence1);
      await ctx.db.upsertProfilePresenceCache(presence2);

      await ctx.db.deleteProfilePresenceCacheBySd('sd-1');

      const presences = await ctx.db.getProfilePresenceCacheBySd('sd-1');
      expect(presences).toEqual([]);
    });
  });

  describe('Image Cache Operations', () => {
    const testSdId = 'test-sd-for-images';

    beforeEach(async () => {
      // Create a storage directory for foreign key constraints
      await ctx.db.createStorageDir(testSdId, 'Test SD', '/tmp/test-sd');
    });

    it('should insert and retrieve an image', async () => {
      const image = createTestImage({
        id: 'img-001' as UUID,
        sdId: testSdId,
        filename: 'img-001.png',
        mimeType: 'image/png',
        width: 1920,
        height: 1080,
        size: 1024000,
      });

      await ctx.db.upsertImage(image);
      const retrieved = await ctx.db.getImage('img-001' as UUID);

      expect(retrieved).not.toBeNull();
      expect(retrieved?.id).toBe('img-001');
      expect(retrieved?.filename).toBe('img-001.png');
      expect(retrieved?.mimeType).toBe('image/png');
      expect(retrieved?.width).toBe(1920);
      expect(retrieved?.height).toBe(1080);
    });

    it('should handle null dimensions', async () => {
      const image = createTestImage({
        id: 'img-002' as UUID,
        sdId: testSdId,
        filename: 'img-002.jpg',
        mimeType: 'image/jpeg',
        width: null,
        height: null,
        size: 512000,
      });

      await ctx.db.upsertImage(image);
      const retrieved = await ctx.db.getImage('img-002' as UUID);

      expect(retrieved?.width).toBeNull();
      expect(retrieved?.height).toBeNull();
    });

    it('should update existing image on upsert', async () => {
      const image = createTestImage({
        id: 'img-003' as UUID,
        sdId: testSdId,
        filename: 'img-003.png',
        width: 800,
        height: 600,
        size: 100000,
      });

      await ctx.db.upsertImage(image);

      // Update with new dimensions
      const updated = {
        ...image,
        width: 1600,
        height: 1200,
        size: 200000,
      };

      await ctx.db.upsertImage(updated);
      const retrieved = await ctx.db.getImage('img-003' as UUID);

      expect(retrieved?.width).toBe(1600);
      expect(retrieved?.height).toBe(1200);
    });

    it('should get all images by SD', async () => {
      const images = [
        createTestImage({
          id: 'img-a' as UUID,
          sdId: testSdId,
          filename: 'img-a.png',
          created: Date.now() - 2000,
        }),
        createTestImage({
          id: 'img-b' as UUID,
          sdId: testSdId,
          filename: 'img-b.jpg',
          mimeType: 'image/jpeg',
          created: Date.now() - 1000,
        }),
        createTestImage({
          id: 'img-c' as UUID,
          sdId: testSdId,
          filename: 'img-c.gif',
          mimeType: 'image/gif',
          created: Date.now(),
        }),
      ];

      for (const img of images) {
        await ctx.db.upsertImage(img);
      }

      const retrieved = await ctx.db.getImagesBySd(testSdId);
      expect(retrieved).toHaveLength(3);
      // Should be ordered by created DESC (newest first)
      expect(retrieved[0]?.id).toBe('img-c');
      expect(retrieved[1]?.id).toBe('img-b');
      expect(retrieved[2]?.id).toBe('img-a');
    });

    it('should delete an image', async () => {
      const image = createTestImage({
        id: 'img-delete' as UUID,
        sdId: testSdId,
        filename: 'img-delete.png',
      });

      await ctx.db.upsertImage(image);
      expect(await ctx.db.getImage('img-delete' as UUID)).not.toBeNull();

      await ctx.db.deleteImage('img-delete' as UUID);
      expect(await ctx.db.getImage('img-delete' as UUID)).toBeNull();
    });

    it('should check if image exists', async () => {
      const image = createTestImage({
        id: 'img-exists' as UUID,
        sdId: testSdId,
        filename: 'img-exists.png',
      });

      expect(await ctx.db.imageExists('img-exists' as UUID)).toBe(false);

      await ctx.db.upsertImage(image);
      expect(await ctx.db.imageExists('img-exists' as UUID)).toBe(true);

      await ctx.db.deleteImage('img-exists' as UUID);
      expect(await ctx.db.imageExists('img-exists' as UUID)).toBe(false);
    });

    it('should get image storage size', async () => {
      const images = [
        createTestImage({
          id: 'img-size-1' as UUID,
          sdId: testSdId,
          filename: 'img-size-1.png',
          size: 1000,
        }),
        createTestImage({
          id: 'img-size-2' as UUID,
          sdId: testSdId,
          filename: 'img-size-2.png',
          size: 2000,
        }),
        createTestImage({
          id: 'img-size-3' as UUID,
          sdId: testSdId,
          filename: 'img-size-3.png',
          size: 3000,
        }),
      ];

      for (const img of images) {
        await ctx.db.upsertImage(img);
      }

      const totalSize = await ctx.db.getImageStorageSize(testSdId);
      expect(totalSize).toBe(6000); // 1000 + 2000 + 3000
    });

    it('should get image count', async () => {
      expect(await ctx.db.getImageCount(testSdId)).toBe(0);

      const images = [
        createTestImage({
          id: 'img-count-1' as UUID,
          sdId: testSdId,
          filename: 'img-count-1.png',
        }),
        createTestImage({
          id: 'img-count-2' as UUID,
          sdId: testSdId,
          filename: 'img-count-2.png',
        }),
      ];

      for (const img of images) {
        await ctx.db.upsertImage(img);
      }

      expect(await ctx.db.getImageCount(testSdId)).toBe(2);
    });

    it('should return 0 for storage size of SD with no images', async () => {
      const size = await ctx.db.getImageStorageSize('empty-sd');
      expect(size).toBe(0);
    });

    it('should return null for non-existent image', async () => {
      const image = await ctx.db.getImage('non-existent' as UUID);
      expect(image).toBeNull();
    });
  });
});
