/**
 * Database Profile Presence Cache Tests
 *
 * Tests for profile presence cache operations.
 * Extracted from database.test.ts for modularity.
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';

describe('SqliteDatabase Profile Presence Cache', () => {
  let ctx: TestDatabaseContext;

  beforeEach(async () => {
    ctx = await createTestDatabase();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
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
});
